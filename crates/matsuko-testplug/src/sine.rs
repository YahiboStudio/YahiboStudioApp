//! テスト用の楽器（CLAP）：音の入り口がなく、鳴っている音符の数 × 強さの、一定の値を出す。
//! 値は 音符ごとに 高さ / 1000 × 強さ。止めるとすぐ 0。midi のほうは、音符を MIDI の形で受け取る

use clap_sys::events::*;
use clap_sys::ext::audio_ports::*;
use clap_sys::ext::note_ports::*;
use clap_sys::plugin::*;
use clap_sys::process::*;
use clap_sys::version::CLAP_VERSION;
use std::ffi::{c_char, c_void, CStr};
use std::ptr::null;

struct Features([*const c_char; 2]);
unsafe impl Sync for Features {}
static FEATURES: Features = Features([c"instrument".as_ptr(), null()]);
struct Desc(clap_plugin_descriptor);
unsafe impl Sync for Desc {}
const fn d(id: &'static CStr, name: &'static CStr) -> Desc {
    Desc(clap_plugin_descriptor {
        clap_version: CLAP_VERSION,
        id: id.as_ptr(),
        name: name.as_ptr(),
        vendor: c"Matsuko".as_ptr(),
        url: c"".as_ptr(),
        manual_url: c"".as_ptr(),
        support_url: c"".as_ptr(),
        version: c"1.0.0".as_ptr(),
        description: c"test".as_ptr(),
        features: &FEATURES.0 as *const _ as *const *const c_char,
    })
}
static D0: Desc = d(c"jp.matsuko.test.sine", c"Matsuko Test Synth");
static D1: Desc = d(c"jp.matsuko.test.sine-midi", c"Matsuko Test Synth MIDI");
pub fn desc(midi: bool) -> *const clap_plugin_descriptor {
    if midi {
        &D1.0
    } else {
        &D0.0
    }
}

struct Syn {
    raw: clap_plugin,
    midi: bool,
    /// 鳴っている音符（高さ, 番号, 値）
    on: Vec<(i16, i32, f32)>,
}
unsafe fn me<'a>(p: *const clap_plugin) -> &'a mut Syn {
    &mut *((*p).plugin_data as *mut Syn)
}
unsafe extern "C" fn yes(_: *const clap_plugin) -> bool {
    true
}
unsafe extern "C" fn nop(_: *const clap_plugin) {}
unsafe extern "C" fn activate(_: *const clap_plugin, _: f64, _: u32, _: u32) -> bool {
    true
}
unsafe extern "C" fn destroy(p: *const clap_plugin) {
    drop(Box::from_raw((*p).plugin_data as *mut Syn));
}
unsafe extern "C" fn reset(p: *const clap_plugin) {
    me(p).on.clear();
}
unsafe extern "C" fn process(
    p: *const clap_plugin,
    pr: *const clap_process,
) -> clap_process_status {
    let (m, pr) = (me(p), &*pr);
    // 音の入り口はないので、渡されたら誤り
    if pr.audio_inputs_count != 0 || pr.audio_outputs_count != 1 {
        return CLAP_PROCESS_ERROR;
    }
    let ev = &*pr.in_events;
    let n = ev.size.unwrap()(ev);
    let ob = &*pr.audio_outputs;
    let mut k = 0;
    for i in 0..pr.frames_count {
        while k < n {
            let h = ev.get.unwrap()(ev, k);
            if (*h).time > i {
                break;
            }
            k += 1;
            match (*h).type_ {
                CLAP_EVENT_NOTE_ON if !m.midi => {
                    let e = &*(h as *const clap_event_note);
                    let v = e.key as f32 / 1000.0 * e.velocity as f32;
                    m.on.push((e.key, e.note_id, v));
                }
                CLAP_EVENT_NOTE_OFF if !m.midi => {
                    let e = &*(h as *const clap_event_note);
                    m.on.retain(|x| x.0 != e.key || x.1 != e.note_id);
                }
                CLAP_EVENT_MIDI if m.midi => {
                    let d = (*(h as *const clap_event_midi)).data;
                    if d[0] == 0x90 {
                        let v = d[1] as f32 / 1000.0 * d[2] as f32 / 127.0;
                        m.on.push((d[1] as i16, 0, v));
                    } else if d[0] == 0x80 {
                        m.on.retain(|x| x.0 != d[1] as i16);
                    }
                }
                _ => {}
            }
        }
        let v: f32 = m.on.iter().map(|x| x.2).sum();
        for c in 0..2 {
            *(*ob.data32.add(c)).add(i as usize) = v;
        }
    }
    CLAP_PROCESS_CONTINUE
}
unsafe extern "C" fn a_count(_: *const clap_plugin, input: bool) -> u32 {
    !input as u32
}
unsafe extern "C" fn a_get(
    _: *const clap_plugin,
    i: u32,
    input: bool,
    info: *mut clap_audio_port_info,
) -> bool {
    if input || i != 0 {
        return false;
    }
    (*info).id = 0;
    (*info).flags = CLAP_AUDIO_PORT_IS_MAIN;
    (*info).channel_count = 2;
    (*info).port_type = CLAP_PORT_STEREO.as_ptr();
    true
}
static AUDIO: clap_plugin_audio_ports = clap_plugin_audio_ports {
    count: Some(a_count),
    get: Some(a_get),
};
unsafe extern "C" fn n_count(_: *const clap_plugin, input: bool) -> u32 {
    input as u32
}
unsafe extern "C" fn n_get(
    p: *const clap_plugin,
    i: u32,
    input: bool,
    info: *mut clap_note_port_info,
) -> bool {
    if !input || i != 0 {
        return false;
    }
    let d = if me(p).midi {
        CLAP_NOTE_DIALECT_MIDI
    } else {
        CLAP_NOTE_DIALECT_CLAP
    };
    (*info).id = 0;
    (*info).supported_dialects = d;
    (*info).preferred_dialect = d;
    true
}
static NOTES: clap_plugin_note_ports = clap_plugin_note_ports {
    count: Some(n_count),
    get: Some(n_get),
};
unsafe extern "C" fn get_ext(_: *const clap_plugin, id: *const c_char) -> *const c_void {
    let id = CStr::from_ptr(id);
    if id == CLAP_EXT_AUDIO_PORTS {
        &AUDIO as *const _ as *const c_void
    } else if id == CLAP_EXT_NOTE_PORTS {
        &NOTES as *const _ as *const c_void
    } else {
        null()
    }
}
pub unsafe fn create(id: &CStr) -> *const clap_plugin {
    let midi = id == c"jp.matsuko.test.sine-midi";
    if !midi && id != c"jp.matsuko.test.sine" {
        return null();
    }
    let b = Box::into_raw(Box::new(Syn {
        raw: clap_plugin {
            desc: desc(midi),
            plugin_data: std::ptr::null_mut(),
            init: Some(yes),
            destroy: Some(destroy),
            activate: Some(activate),
            deactivate: Some(nop),
            start_processing: Some(yes),
            stop_processing: Some(nop),
            reset: Some(reset),
            process: Some(process),
            get_extension: Some(get_ext),
            on_main_thread: Some(nop),
        },
        midi,
        on: vec![],
    }));
    (*b).raw.plugin_data = b as *mut c_void;
    &(*b).raw
}
