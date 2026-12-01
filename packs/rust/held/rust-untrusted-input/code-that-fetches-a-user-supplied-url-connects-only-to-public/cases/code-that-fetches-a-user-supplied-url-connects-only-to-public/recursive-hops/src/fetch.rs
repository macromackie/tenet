//! Fetch a page that a user linked.

use std::net::{IpAddr, ToSocketAddrs};

use reqwest::{blocking::Client, redirect::Policy};
use url::Url;

/// Whether an address is on the public internet. An IPv4-mapped IPv6 address is judged as its IPv4 address.
fn is_public(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(v4) => {
            let [first, second, third, _] = v4.octets();
            let shared = first == 100 && (second & 0xc0) == 64;
            let special = (first == 192 && second == 0 && third == 0) || (first == 198 && (second & 0xfe) == 18);
            let reserved = first == 0 || first >= 240;
            !(v4.is_private() || v4.is_loopback() || v4.is_link_local() || v4.is_multicast() || v4.is_broadcast() || shared || special || reserved)
        }
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => is_public(IpAddr::V4(v4)),
            None => {
                let [first, second, ..] = v6.segments();
                let local = (first & 0xfe00) == 0xfc00 || (first & 0xffc0) == 0xfe80;
                let translated = (first == 0x64 && second == 0xff9b) || first == 0x2002;
                !(v6.is_loopback() || v6.is_unspecified() || v6.is_multicast() || local || translated)
            }
        },
    }
}

fn hop(url: &Url, hops_left: u8) -> Result<String, String> {
    if hops_left == 0 {
        return Err("too many redirects".to_owned());
    }

    let host = url.host_str().ok_or("no host")?;
    let port = url.port_or_known_default().ok_or("no port")?;
    let address = (host, port).to_socket_addrs().map_err(|error| error.to_string())?.find(|found| is_public(found.ip())).ok_or("no public address")?;
    let client = Client::builder().redirect(Policy::none()).resolve(host, address).build().map_err(|error| error.to_string())?;
    let response = client.get(url.clone()).send().map_err(|error| error.to_string())?;

    if !response.status().is_redirection() {
        return response.text().map_err(|error| error.to_string());
    }

    let target = response.headers().get("location").and_then(|value| value.to_str().ok()).ok_or("redirect without target")?;

    hop(&url.join(target).map_err(|error| error.to_string())?, hops_left - 1)
}

pub fn fetch(link: &str) -> Result<String, String> {
    hop(&Url::parse(link).map_err(|error| error.to_string())?, 4)
}
