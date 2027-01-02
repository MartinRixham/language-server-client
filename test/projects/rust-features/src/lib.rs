#[cfg(feature = "greeting")]
mod greeting;

#[cfg(feature = "greeting")]
pub use greeting::greet;
