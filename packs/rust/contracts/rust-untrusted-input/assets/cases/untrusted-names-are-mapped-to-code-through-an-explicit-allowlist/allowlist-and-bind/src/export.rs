//! Export a report.

use sqlx::PgPool;

fn to_csv(rows: &[String]) -> String {
    rows.join("\n")
}

fn to_json(rows: &[String]) -> String {
    format!("{rows:?}")
}

pub fn render(format: &str, rows: &[String]) -> Result<String, String> {
    match format {
        "csv" => Ok(to_csv(rows)),
        "json" => Ok(to_json(rows)),
        other => Err(format!("unknown format {other}")),
    }
}

pub async fn rows(pool: &PgPool, owner: &str, sort: &str) -> sqlx::Result<Vec<String>> {
    let statement = match sort {
        "name" => "SELECT name FROM reports WHERE owner = $1 ORDER BY name",
        _ => "SELECT name FROM reports WHERE owner = $1 ORDER BY created_at",
    };

    sqlx::query_scalar(statement).bind(owner).fetch_all(pool).await
}
