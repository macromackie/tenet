//! A request body whose signature has been verified.

use axum::{body::Bytes, extract::{FromRequest, Request}, http::StatusCode};
use hmac::{Hmac, Mac};
use sha2::Sha256;
use subtle::ConstantTimeEq;

pub struct Verified(pub Bytes);

impl<S: Send + Sync> FromRequest<S> for Verified {
    type Rejection = StatusCode;

    async fn from_request(request: Request, state: &S) -> Result<Self, StatusCode> {
        let given = request.headers().get("x-signature").and_then(|value| value.to_str().ok()).and_then(|text| hex::decode(text).ok()).ok_or(StatusCode::UNAUTHORIZED)?;
        let body = Bytes::from_request(request, state).await.map_err(|_| StatusCode::BAD_REQUEST)?;
        let mut mac = Hmac::<Sha256>::new_from_slice(b"whsec").expect("any key length");

        mac.update(&body);

        let computed = mac.finalize().into_bytes();

        if bool::from(computed.as_slice().ct_eq(&given)) { Ok(Self(body)) } else { Err(StatusCode::UNAUTHORIZED) }
    }
}
