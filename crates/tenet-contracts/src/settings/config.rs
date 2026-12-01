use std::{fs, io, path::Path};

use serde::{Deserialize, Deserializer, Serialize};

use super::globs::compile_exempt;
use crate::{
    CONFIG_FILE,
    Exempt,
    Fixed,
    Models,
    Problem,
    Reshape,
    Settings,
    vocabulary::{OneOrMany, find_line_column, is_name, is_pack},
};

/// The built-in budget for one command, in dollars.
pub const DEFAULT_BUDGET_USD: f64 = 5.0;

/// The built-in examiner model: large, and never the keeper's model.
pub const DEFAULT_EXAMINER_MODEL: &str = "openai/gpt-6.2-sol";

/// The built-in keeper model: small and fast, one per contract.
pub const DEFAULT_KEEPER_MODEL: &str = "deepseek/deepseek-v4.1-flash-1017";

/// The built-in lead model: large, one per run.
pub const DEFAULT_LEAD_MODEL: &str = "anthropic/claude-sonnet-5.5";

/// The `[budget]` table of `tenet.toml`.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct BudgetConfig {
    pub usd: f64,
}

/// `tenet.toml` as it is written. Every table and key is optional.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub budget: Option<BudgetConfig>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub exempt: Vec<Exempt>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fixed: Option<Fixed>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub models: Option<ModelsConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pack: Option<PackConfig>,
}

/// The `[models]` table of `tenet.toml`.
#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ModelsConfig {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub examiner: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keeper: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lead: Option<String>,
}

/// What the caller passes over `tenet.toml`: the `--budget` and `--private` flags, and the
/// model ids it read from `TENET_KEEPER_MODEL`, `TENET_LEAD_MODEL` and `TENET_EXAMINER_MODEL`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Overrides {
    pub budget_usd: Option<f64>,
    pub examiner: Option<String>,
    pub is_private: bool,
    pub keeper: Option<String>,
    pub lead: Option<String>,
}

/// The `[pack]` table of `tenet.toml`. `use` is written as one string or a list, and without
/// it the packs are not chosen yet. `[[pack.exempt]]` names paths that pack contracts leave alone.
#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PackConfig {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub exempt: Vec<PackExempt>,
    #[serde(
        default,
        deserialize_with = "decode_one_or_many",
        rename = "use",
        skip_serializing_if = "Option::is_none"
    )]
    pub uses: Option<Vec<String>>,
}

/// One `[[pack.exempt]]` entry: a path that no pack contract governs, or with `contract` only
/// the pack contract of that name, and why.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PackExempt {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contract: Option<String>,
    pub path: String,
    pub reason: String,
}

/// Tell whether the project root has a `tenet.toml`, even one that does not parse.
#[inline]
#[must_use]
pub fn has_config(root: &Path) -> bool {
    fs::symlink_metadata(root.join(CONFIG_FILE)).is_ok()
}

/// Read `tenet.toml` at the project root. A missing file is the empty configuration. A
/// malformed file, an unknown key or a bad value is a problem with its line.
#[inline]
pub fn read_config(root: &Path) -> Result<Config, Problem> {
    let text = match fs::read_to_string(root.join(CONFIG_FILE)) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Config::default()),
        Err(error) => return Err(Problem::from_io(CONFIG_FILE, &error)),
    };
    parse_config(&text)
}

/// Parse the text of `tenet.toml` and check its values.
#[inline]
pub fn parse_config(text: &str) -> Result<Config, Problem> {
    let config: Config = toml::from_str(text).map_err(|error| {
        let problem = Problem::new(CONFIG_FILE, error.message().trim().to_owned());

        match error.span() {
            Some(span) => {
                let (line, column) = find_line_column(text, span.start);
                problem.with_location(line, Some(column))
            },
            None => problem,
        }
    })?;
    check_config(&config, text)?;
    Ok(config)
}

/// `tenet.toml` as it is written for `config`.
#[inline]
#[must_use]
pub fn render_config(config: &Config) -> String {
    toml::to_string(config).unwrap_or_default()
}

/// The settings of one job: each value from `overrides`, else `tenet.toml`, else the built-in
/// default. The examiner may not be the keeper's model.
#[inline]
pub fn resolve_settings(config: &Config, overrides: &Overrides) -> Result<Settings, Problem> {
    let models = config.models.clone().unwrap_or_default();
    let pick = |over: Option<&String>, written: Option<String>, default: &str| {
        over.cloned()
            .or(written)
            .unwrap_or_else(|| default.to_owned())
    };
    let resolved = Models {
        examiner: pick(
            overrides.examiner.as_ref(),
            models.examiner,
            DEFAULT_EXAMINER_MODEL,
        ),
        keeper: pick(
            overrides.keeper.as_ref(),
            models.keeper,
            DEFAULT_KEEPER_MODEL,
        ),
        lead: pick(overrides.lead.as_ref(), models.lead, DEFAULT_LEAD_MODEL),
    };

    if resolved.examiner == resolved.keeper {
        return Err(Problem::new(
            CONFIG_FILE,
            format!(
                "the examiner model {:?} is also the keeper model",
                resolved.keeper
            ),
        )
        .with_help("Choose an examiner model that differs from the keeper's."));
    }

    let fixed = config.fixed.clone().unwrap_or(Fixed {
        reshape: None,
        suite: None,
        surface: None,
    });
    Ok(Settings {
        budget_usd: overrides
            .budget_usd
            .or_else(|| config.budget.map(|budget| budget.usd))
            .unwrap_or(DEFAULT_BUDGET_USD),
        exempt: (!config.exempt.is_empty()).then(|| config.exempt.clone()),
        fixed: Some(Fixed {
            reshape: Some(fixed.reshape.unwrap_or(Reshape::Off)),
            ..fixed
        }),
        is_private: overrides.is_private,
        models: resolved,
    })
}

/// Write `tenet.toml` at the project root.
#[inline]
pub fn write_config(root: &Path, config: &Config) -> Result<(), Problem> {
    fs::write(root.join(CONFIG_FILE), render_config(config))
        .map_err(|error| Problem::from_io(CONFIG_FILE, &error))
}

fn check_config(config: &Config, text: &str) -> Result<(), Problem> {
    let at =
        |key: &str, value: &str, message: String| build_located_problem(text, key, value, message);

    if let Some(budget) = config
        .budget
        .filter(|budget| !budget.usd.is_finite() || budget.usd < 0.0_f64)
    {
        return Err(at(
            "usd",
            "",
            format!(
                "the budget {:?} is not a number of dollars of 0 or more",
                budget.usd
            ),
        ));
    }

    let models = config.models.clone().unwrap_or_default();

    if [models.examiner, models.keeper, models.lead]
        .iter()
        .flatten()
        .any(|model| model.trim().is_empty())
    {
        return Err(at("[models]", "", "a model id is empty".to_owned()));
    }

    let pack = config.pack.clone().unwrap_or_default();

    if let Some(bad) = pack.uses.iter().flatten().find(|value| !is_pack(value)) {
        return Err(at(
            "use",
            "",
            format!("the pack {bad:?} is not written `<pack>@<version>`"),
        ));
    }

    check_exemptions(config, &pack, text)
}

/// Check that every exempt path is a valid glob and every `contract` is a contract name.
fn check_exemptions(config: &Config, pack: &PackConfig, text: &str) -> Result<(), Problem> {
    let paths = config.exempt.iter().map(|entry| &entry.path);

    for path in paths.chain(pack.exempt.iter().map(|entry| &entry.path)) {
        drop(
            compile_exempt(path)
                .map_err(|error| build_located_problem(text, "path", path, error.to_string()))?,
        );
    }

    for entry in &pack.exempt {
        if let Some(bad) = entry.contract.as_deref().filter(|name| !is_name(name)) {
            return Err(build_located_problem(
                text,
                "contract",
                bad,
                format!("the contract {bad:?} is not a contract name"),
            ));
        }
    }

    Ok(())
}

/// A problem located at the first line of `text` that starts with `key` and holds `value`.
fn build_located_problem(text: &str, key: &str, value: &str, message: String) -> Problem {
    let line = (1_usize..)
        .zip(text.lines())
        .find(|(_, line)| line.trim_start().starts_with(key) && line.contains(value))
        .map_or(1, |(number, _)| number);
    Problem::new(CONFIG_FILE, message).with_location(line, None)
}

fn decode_one_or_many<'de, Decoder>(
    deserializer: Decoder,
) -> Result<Option<Vec<String>>, Decoder::Error>
where
    Decoder: Deserializer<'de>,
{
    OneOrMany::deserialize(deserializer).map(|value| Some(value.0))
}
