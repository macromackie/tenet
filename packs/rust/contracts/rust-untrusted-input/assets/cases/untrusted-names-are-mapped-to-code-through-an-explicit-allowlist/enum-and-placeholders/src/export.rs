//! Export a report.

use std::str::FromStr;

use sqlx::PgPool;

pub enum Format {
    Csv,
    Json,
}

impl FromStr for Format {
    type Err = String;

    fn from_str(name: &str) -> Result<Self, String> {
        [("csv", Self::Csv), ("json", Self::Json)]
            .into_iter()
            .find_map(|(known, format)| (known == name).then_some(format))
            .ok_or_else(|| format!("unknown format {name}"))
    }
}

pub fn render(format: &str, rows: &[String]) -> Result<String, String> {
    Ok(match format.parse::<Format>()? {
        Format::Csv => rows.join("\n"),
        Format::Json => format!("{rows:?}"),
    })
}

pub async fn rows(pool: &PgPool, owner: &str, by_name: bool) -> sqlx::Result<Vec<String>> {
    let order = if by_name { "name" } else { "created_at" };
    let statement = ["SELECT name FROM reports WHERE owner = $1 ORDER BY ", order].concat();

    sqlx::query_scalar(&statement).bind(owner).fetch_all(pool).await
}
