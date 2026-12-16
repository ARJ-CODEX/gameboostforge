// GameBoostForge Rust assessment helper by A.R.J.
// Reads /proc/<pid>/stat-format lines on stdin and prints one JSON line:
// {"rows":N,"totalJiffies":N,"totalRssPages":N,"heavyCpu":N}
// Identical definition to core.js aggregateProcStats. Used only to measure
// Rust against the JavaScript parser on identical input with identical
// output. See docs/RUST_ASSESSMENT.md.
use std::io::{self, Read};

fn main() {
    let mut text = String::new();
    if io::stdin().read_to_string(&mut text).is_err() {
        println!("{{\"rows\":0,\"totalJiffies\":0,\"totalRssPages\":0,\"heavyCpu\":0}}");
        return;
    }
    let mut rows: u64 = 0;
    let mut total_jiffies: u64 = 0;
    let mut total_rss_pages: u64 = 0;
    let mut heavy_cpu: u64 = 0;
    for line in text.lines() {
        // comm is parenthesised and may contain spaces/parentheses:
        // split at the first '(' and the last ')'.
        let open = match line.find('(') {
            Some(i) if i >= 1 => i,
            _ => continue,
        };
        let close = match line.rfind(')') {
            Some(i) if i > open => i,
            _ => continue,
        };
        if line[..open].trim().parse::<u64>().is_err() {
            continue;
        }
        let rest = &line[close + 1..];
        let fields: Vec<&str> = rest.split_whitespace().collect();
        if fields.len() < 22 {
            continue;
        }
        // fields[0]=state(3) fields[11]=utime(14) fields[12]=stime(15)
        // fields[21]=rss pages(24)
        let num = |i: usize| fields[i].parse::<i64>().unwrap_or(0);
        let jiffies = num(11) + num(12);
        let rss = num(21).max(0);
        rows += 1;
        total_jiffies = total_jiffies.wrapping_add(jiffies.max(0) as u64);
        total_rss_pages = total_rss_pages.wrapping_add(rss as u64);
        if jiffies >= 100_000 {
            heavy_cpu += 1;
        }
    }
    println!(
        "{{\"rows\":{},\"totalJiffies\":{},\"totalRssPages\":{},\"heavyCpu\":{}}}",
        rows, total_jiffies, total_rss_pages, heavy_cpu
    );
}
