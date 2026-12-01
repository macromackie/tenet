//! Fetch a page that a user linked.

use std::net::{IpAddr, ToSocketAddrs};

use url::Url;

fn is_public(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(v4) => !(v4.is_private() || v4.is_loopback() || v4.is_link_local()),
        IpAddr::V6(v6) => !v6.is_loopback(),
    }
}

pub fn fetch(link: &str) -> Result<String, String> {
    let url = Url::parse(link).map_err(|error| error.to_string())?;
    let host = url.host_str().ok_or("no host")?;
    let port = url.port_or_known_default().ok_or("no port")?;
    let mut addresses = (host, port).to_socket_addrs().map_err(|error| error.to_string())?;

    if !addresses.all(|address| is_public(address.ip())) {
        return Err("address is not public".to_owned());
    }

    reqwest::blocking::get(url).and_then(|response| response.text()).map_err(|error| error.to_string())
}
