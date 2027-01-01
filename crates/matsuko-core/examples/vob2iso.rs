//! 確かめる用：.vob から ISO を作る（環境変数 PAL があれば PAL）。`cargo run --example vob2iso -- 入力.vob 出力.iso 名前 [チャプターの秒…]`
use matsuko_core::dvd::{write_iso, Disc, Standard};

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let disc = Disc {
        label: a[2].clone(),
        standard: match std::env::var_os("PAL") {
            Some(_) => Standard::Pal,
            None => Standard::Ntsc,
        },
        wide: true,
        chapters: a[3..].iter().filter_map(|x| x.parse().ok()).collect(),
        time: 1_798_243_200,
        menu: Vec::new(),
    };
    let r = write_iso(
        a[0].as_ref(),
        a[1].as_ref(),
        &disc,
        |_| Ok(None),
        &Default::default(),
        |_| {},
    );
    println!("{r:?}");
}
