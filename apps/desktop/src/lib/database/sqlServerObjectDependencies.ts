import type { DatabaseDependencyProvider, DependencyTreeNode } from "@/lib/database/databaseObjectDependencies";
import { isSqlServerLinkedNode } from "@/lib/database/sqlServerLinkedServers";

const objectKinds = new Map<DependencyTreeNode["type"], string>([
  ["table", "'U'"],
  ["view", "'V'"],
  ["procedure", "'P', 'PC'"],
  ["function", "'FN', 'IF', 'TF', 'FS', 'FT', 'AF'"],
  ["trigger", "'TR', 'TA'"],
]);

function target(node: DependencyTreeNode) {
  const kinds = objectKinds.get(node.type);
  const name = node.objectName || (node.type === "table" || node.type === "view" ? node.tableName : undefined) || node.label;
  if (!kinds || !node.schema || !name || isSqlServerLinkedNode(node)) return null;
  return { kinds, name, schema: node.schema };
}

function literal(value: string) {
  return `N'${value.replaceAll("'", "''")}'`;
}

// Catalog IDs are scoped to the selected database. Cross-database and
// late-bound references have no local ID: retain their names independently,
// without resolving them to a similarly named object in the current database.
export const sqlServerDependencyProvider: DatabaseDependencyProvider = {
  databaseType: "sqlserver",
  supports: (node) => target(node) !== null,
  buildQuery(node) {
    const selected = target(node);
    if (!selected) return null;
    return `WITH selected_object AS (
  SELECT o.object_id
  FROM sys.objects AS o
  JOIN sys.schemas AS s ON s.schema_id = o.schema_id
  WHERE s.name = ${literal(selected.schema)}
    AND o.name = ${literal(selected.name)}
    AND o.type IN (${selected.kinds})
), object_edges AS (
  SELECT referencing_id AS source_id, referenced_id AS target_id
  FROM sys.sql_expression_dependencies
  WHERE referencing_class = 1 AND referenced_class = 1 AND referenced_id IS NOT NULL
  UNION ALL
  SELECT parent_object_id, referenced_object_id FROM sys.foreign_keys
  UNION ALL
  SELECT object_id, parent_id FROM sys.triggers WHERE parent_class = 1
), related_objects AS (
  SELECT 'DEPENDS_ON' AS direction, e.target_id AS related_id
  FROM selected_object AS t JOIN object_edges AS e ON e.source_id = t.object_id
  UNION ALL
  SELECT 'REFERENCED_BY', e.source_id
  FROM selected_object AS t JOIN object_edges AS e ON e.target_id = t.object_id
)
SELECT r.direction AS DIRECTION, s.name AS SCHEMA_NAME, o.name AS OBJECT_NAME,
       o.type_desc AS OBJECT_TYPE, DB_NAME() AS DATABASE_NAME, CAST(NULL AS nvarchar(128)) AS SERVER_NAME
FROM related_objects AS r
JOIN sys.objects AS o ON o.object_id = r.related_id
JOIN sys.schemas AS s ON s.schema_id = o.schema_id
UNION
SELECT 'DEPENDS_ON', d.referenced_schema_name, d.referenced_entity_name,
       'UNRESOLVED', d.referenced_database_name, d.referenced_server_name
FROM selected_object AS t JOIN sys.sql_expression_dependencies AS d ON d.referencing_id = t.object_id
WHERE d.referencing_class = 1 AND d.referenced_class = 1 AND d.referenced_id IS NULL
ORDER BY DIRECTION, SERVER_NAME, DATABASE_NAME, SCHEMA_NAME, OBJECT_NAME;`;
  },
};
