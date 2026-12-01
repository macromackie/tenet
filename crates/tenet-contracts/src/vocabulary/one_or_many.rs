use core::fmt;

use serde::{
    Deserialize,
    Deserializer,
    de::{Error, SeqAccess, Visitor},
};

/// A value written as one string or as a list of strings, such as `governs` or `[pack] use`.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub(crate) struct OneOrMany(pub Vec<String>);

struct OneOrManyVisitor;

impl<'de> Deserialize<'de> for OneOrMany {
    #[inline]
    fn deserialize<Decoder>(deserializer: Decoder) -> Result<Self, Decoder::Error>
    where
        Decoder: Deserializer<'de>,
    {
        deserializer.deserialize_any(OneOrManyVisitor)
    }
}

impl<'de> Visitor<'de> for OneOrManyVisitor {
    type Value = OneOrMany;

    fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("one string or a list of strings")
    }

    fn visit_seq<Access>(self, mut seq: Access) -> Result<Self::Value, Access::Error>
    where
        Access: SeqAccess<'de>,
    {
        let mut items = Vec::new();

        while let Some(item) = seq.next_element::<String>()? {
            items.push(item);
        }

        Ok(OneOrMany(items))
    }

    fn visit_str<Failure>(self, value: &str) -> Result<Self::Value, Failure>
    where
        Failure: Error,
    {
        Ok(OneOrMany(vec![value.to_owned()]))
    }
}
