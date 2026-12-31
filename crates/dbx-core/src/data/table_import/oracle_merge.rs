//! One MERGE per import row keeps repeated keys deterministic, supports LOB
//! values without a UNION and preserves the importer's per-row diagnostics.
pub(super) fn oracle_merge_sql(
    table: &str,
    columns: &[String],
    keys: &[String],
    select_rows: Vec<String>,
    hard_sql_bytes: Option<usize>,
) -> Result<Vec<String>, String> {
    // Identifiers have already been quoted by the Oracle dialect. Compare
    // exactly: quoted Oracle identifiers differing only by case are distinct.
    if keys.is_empty() || keys.iter().any(|key| !columns.contains(key)) {
        return Err("Update-existing import requires every target primary-key column to be mapped".into());
    }
    let mut matches = Vec::new();
    let mut updates = Vec::new();
    let mut values = Vec::new();
    for (index, column) in columns.iter().enumerate() {
        let value = format!("s.c{index}");
        let assignment = format!("t.{column} = {value}");
        if keys.contains(column) {
            matches.push(assignment);
        } else {
            updates.push(assignment);
        }
        values.push(value);
    }
    if updates.is_empty() {
        return Err("Update-existing import requires at least one mapped non-primary-key column".into());
    }

    let prefix = format!("MERGE INTO {table} t USING (");
    let suffix = format!(
        ") s ON ({})\nWHEN MATCHED THEN UPDATE SET {}\nWHEN NOT MATCHED THEN INSERT ({}) VALUES ({})",
        matches.join(" AND "),
        updates.join(", "),
        columns.join(", "),
        values.join(", "),
    );
    select_rows
        .into_iter()
        .map(|row| {
            let sql = format!("{prefix}{row}{suffix}");
            if hard_sql_bytes.is_some_and(|limit| sql.len() > limit) {
                return Err("Oracle MERGE exceeds the import SQL byte limit".to_string());
            }
            Ok(sql)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::oracle_merge_sql;

    #[test]
    fn composite_keys_and_distinct_quoted_names() {
        let columns = [r#""A""#.to_string(), r#""B""#.to_string(), r#""b""#.to_string()];
        let row = "SELECT 1 AS c0, 2 AS c1, NULL AS c2 FROM dual".to_string();
        let sql =
            oracle_merge_sql(r#""S"."T""#, &columns, &columns[..2], vec![row.clone(), row.clone()], None).unwrap();
        assert_eq!(sql.len(), 2);
        assert_eq!(
            sql[0],
            format!(
                r#"MERGE INTO "S"."T" t USING ({row}) s ON (t."A" = s.c0 AND t."B" = s.c1)
WHEN MATCHED THEN UPDATE SET t."b" = s.c2
WHEN NOT MATCHED THEN INSERT ("A", "B", "b") VALUES (s.c0, s.c1, s.c2)"#
            )
        );
        assert!(oracle_merge_sql("t", &columns, &columns[..2], vec![row], Some(16)).is_err());
    }

    #[test]
    fn rejects_missing_keys_and_key_only_mappings() {
        let columns = ["A".to_string(), "B".to_string()];
        for keys in [&[][..], &columns[..], &["C".to_string()][..]] {
            assert!(oracle_merge_sql("t", &columns, keys, vec![], None).is_err());
        }
    }
}
