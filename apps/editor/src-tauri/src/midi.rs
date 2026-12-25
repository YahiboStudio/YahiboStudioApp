//! MIDI キーボード（docs/plugin-plan.md の M4）。
//!
//! - midi_listen で、使う機器と鳴らすトラックを決める。届いた音は、画面を通さずに音声エンジンへ渡す（遅れを小さくする）
//! - 同じ音を「midi-in」で画面にも知らせる（録音・表示）。pos はそのとき聞こえていたタイムラインの秒（再生中だけ）
//! - ペダル（CC 64）を踏んでいる間に離した音は、ペダルを上げるまで伸ばす

use std::collections::BTreeSet;
use std::sync::{Mutex, OnceLock};

use midir::{Ignore, MidiInput, MidiInputConnection};
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};

use crate::audio::AudioEngine;

const NAME: &str = "Matsuko Editor";

#[derive(Default)]
struct Io {
    /// つないでいる機器（名前と、つなぎ）
    on: Vec<(String, MidiInputConnection<()>)>,
}
#[derive(Default)]
struct Play {
    /// 鳴らすトラック
    track: Option<String>,
    keys: Keys,
}
fn io() -> &'static Mutex<Io> {
    static S: OnceLock<Mutex<Io>> = OnceLock::new();
    S.get_or_init(Default::default)
}
fn play() -> &'static Mutex<Play> {
    static S: OnceLock<Mutex<Play>> = OnceLock::new();
    S.get_or_init(Default::default)
}

/// 押している鍵と、ペダル
#[derive(Default)]
struct Keys {
    down: BTreeSet<u8>,
    held: BTreeSet<u8>,
    pedal: bool,
}
impl Keys {
    /// 届いたバイト列 → 鳴らす・止める音（高さ、強さ。0 で止める）
    fn feed(&mut self, m: &[u8]) -> Vec<(u8, u8)> {
        let [st, a, b] = *m else { return vec![] };
        match (st & 0xf0, b) {
            (0x90, 1..) => {
                self.held.remove(&a);
                self.down.insert(a);
                vec![(a, b)]
            }
            (0x80 | 0x90, _) => {
                if !self.down.remove(&a) {
                    return vec![];
                }
                if self.pedal {
                    self.held.insert(a);
                    return vec![];
                }
                vec![(a, 0)]
            }
            (0xb0, v) if a == 64 => {
                self.pedal = v >= 64;
                if self.pedal {
                    return vec![];
                }
                std::mem::take(&mut self.held)
                    .into_iter()
                    .map(|p| (p, 0))
                    .collect()
            }
            // すべての音を止める
            (0xb0, _) if a == 120 || a == 123 => self.release(),
            _ => vec![],
        }
    }
    fn release(&mut self) -> Vec<(u8, u8)> {
        self.pedal = false;
        let mut l = std::mem::take(&mut self.down);
        l.append(&mut self.held);
        l.into_iter().map(|p| (p, 0)).collect()
    }
}

fn send(app: &AppHandle, tr: &Option<String>, l: Vec<(u8, u8)>) {
    let Some(tr) = tr else { return };
    let eng = app.state::<AudioEngine>();
    let pos = eng.heard();
    for (p, v) in l {
        let _ = eng.note(tr, p as i32, v as f64);
        let _ = app.emit("midi-in", json!({"tr": tr, "p": p, "v": v, "pos": pos}));
    }
}
fn on_message(app: &AppHandle, m: &[u8]) {
    let mut g = play().lock().unwrap_or_else(|e| e.into_inner());
    let l = g.keys.feed(m);
    send(app, &g.track, l);
}

fn input() -> Result<MidiInput, String> {
    let mut m = MidiInput::new(NAME).map_err(|e| e.to_string())?;
    // 時計・生存の知らせ・SysEx は使わない
    m.ignore(Ignore::All);
    Ok(m)
}
fn names() -> Vec<String> {
    let Ok(m) = input() else { return vec![] };
    m.ports()
        .iter()
        .filter_map(|p| m.port_name(p).ok())
        // Linux：アプリの中だけの通り道は出さない
        .filter(|n| !n.starts_with("Midi Through"))
        .collect()
}

/// つながっている MIDI の入力の機器の名前
#[tauri::command]
pub async fn midi_inputs() -> Vec<String> {
    names()
}

/// 使う機器（None：使わない、""：すべて、ほかは名前）と、鳴らすトラック。つないだ機器の名前を返す
#[tauri::command]
pub async fn midi_listen(
    app: AppHandle,
    device: Option<String>,
    track: Option<String>,
) -> Result<Vec<String>, String> {
    {
        let mut g = play().lock().unwrap_or_else(|e| e.into_inner());
        if g.track != track {
            let l = g.keys.release();
            let old = std::mem::replace(&mut g.track, track.clone());
            send(&app, &old, l);
        }
    }
    let want: Vec<String> = match (&device, &track) {
        (Some(d), Some(_)) => names()
            .into_iter()
            .filter(|n| d.is_empty() || n == d)
            .collect(),
        _ => vec![],
    };
    let mut g = io().lock().unwrap_or_else(|e| e.into_inner());
    g.on.retain(|(n, _)| want.contains(n));
    let mut err = None;
    for n in &want {
        if g.on.iter().any(|x| x.0 == *n) {
            continue;
        }
        let m = input()?;
        let ports = m.ports();
        let port = ports.iter().find(|p| m.port_name(p).as_ref() == Ok(n));
        let Some(port) = port else { continue };
        let app2 = app.clone();
        match m.connect(port, "matsuko-in", move |_, b, _| on_message(&app2, b), ()) {
            Ok(c) => g.on.push((n.clone(), c)),
            Err(e) => err = Some(format!("{n}：{e}")),
        }
    }
    if g.on.is_empty() {
        if let Some(e) = err {
            return Err(e);
        }
    } else {
        app.state::<AudioEngine>().warm();
    }
    Ok(g.on.iter().map(|x| x.0.clone()).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pedal_holds_notes() {
        let mut k = Keys::default();
        assert_eq!(k.feed(&[0x90, 60, 100]), vec![(60, 100)]);
        assert_eq!(k.feed(&[0x90, 60, 0]), vec![(60, 0)]); // 強さ 0 は離す
        k.feed(&[0x91, 64, 90]);
        assert_eq!(k.feed(&[0xb0, 64, 127]), vec![]);
        assert_eq!(k.feed(&[0x80, 64, 0]), vec![]); // ペダルで伸びる
        k.feed(&[0x90, 67, 80]);
        assert_eq!(k.feed(&[0xb0, 64, 0]), vec![(64, 0)]);
        assert_eq!(k.feed(&[0x80, 50, 0]), vec![]); // 押していない鍵
        assert_eq!(k.release(), vec![(67, 0)]);
        assert_eq!(k.feed(&[0xf8]), vec![]);
    }
}
