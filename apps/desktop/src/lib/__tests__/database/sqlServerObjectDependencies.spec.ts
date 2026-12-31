import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { canViewDatabaseObjectDependencies, databaseDependencyProviderFor, type DependencyTreeNode } from "@/lib/database/databaseObjectDependencies";

const provider = databaseDependencyProviderFor("sqlserver")!;
const node: DependencyTreeNode = { type: "table", schema: "O'Brien", label: "orders (table)", tableName: "订单" };

describe("SQL Server object dependencies", () => {
  it("offers the sidebar action only for identifiable local objects", () => {
    for (const type of ["table", "view", "procedure", "function", "trigger"] as const) {
      expect(canViewDatabaseObjectDependencies("sqlserver", { ...node, type })).toBe(true);
    }
    for (const invalid of [{ type: "column" as const }, { schema: undefined }, { linkedServer: "remote" }, { schema: "__dbx_sqlserver_linked__:srv|catalog|dbo" }]) {
      expect(provider.supports({ ...node, ...invalid })).toBe(false);
      expect(provider.buildQuery({ ...node, ...invalid })).toBeNull();
    }
    expect(provider.buildQuery(node)).toContain("s.name = N'O''Brien'");
    expect(provider.buildQuery(node)).toContain("o.name = N'订单'");
    expect(provider.buildQuery({ ...node, type: "trigger", objectName: "tr'g" })).toContain("o.name = N'tr''g'");
  });

  it("deduplicates catalog rows and separates both directions, object classes and external names", () => {
    // Run the joins against a minimal catalog fixture. SQLite accepts the
    // generated SQL after removal of SQL Server's Unicode literal prefixes.
    const db = new DatabaseSync(":memory:");
    try {
      db.function("DB_NAME", () => "local");
      db.exec(`ATTACH ':memory:' AS sys;
        CREATE TABLE sys.schemas(schema_id, name);
        INSERT INTO sys.schemas VALUES (1, 'O''Brien'), (2, 'other');
        CREATE TABLE sys.objects(object_id, schema_id, name, type, type_desc);
        INSERT INTO sys.objects VALUES (10,1,'订单','U','USER_TABLE'), (11,2,'订单','U','USER_TABLE'),
          (12,1,'summary','V','VIEW'), (13,1,'tr','TR','SQL_TRIGGER'), (14,1,'isolated','U','USER_TABLE');
        CREATE TABLE sys.foreign_keys(parent_object_id,referenced_object_id);
        INSERT INTO sys.foreign_keys VALUES (10,11);
        CREATE TABLE sys.triggers(object_id,parent_id,parent_class);
        INSERT INTO sys.triggers VALUES (13,10,1);
        CREATE TABLE sys.sql_expression_dependencies(referencing_id,referenced_id,referencing_class,referenced_class,
          referenced_schema_name,referenced_entity_name,referenced_database_name,referenced_server_name);
        INSERT INTO sys.sql_expression_dependencies VALUES (12,10,1,1,NULL,NULL,NULL,NULL),
          (12,10,1,1,NULL,NULL,NULL,NULL), (10,14,1,6,NULL,NULL,NULL,NULL), (10,NULL,1,1,'other','订单','remote',NULL);`);
      const run = (selected: DependencyTreeNode) => db.prepare(provider.buildQuery(selected)!.replace(/\bN'/g, "'")).all();
      expect(run(node).map((row) => [row.DIRECTION, row.DATABASE_NAME, row.SCHEMA_NAME, row.OBJECT_NAME, row.OBJECT_TYPE])).toEqual([
        ["DEPENDS_ON", "local", "other", "订单", "USER_TABLE"],
        ["DEPENDS_ON", "remote", "other", "订单", "UNRESOLVED"],
        ["REFERENCED_BY", "local", "O'Brien", "summary", "VIEW"],
        ["REFERENCED_BY", "local", "O'Brien", "tr", "SQL_TRIGGER"],
      ]);
      expect(run({ ...node, type: "view" })).toEqual([]);
      expect(run({ ...node, objectName: "isolated" })).toEqual([]);
      expect(run({ ...node, schema: "other" })).toHaveLength(1);
    } finally {
      db.close();
    }
  });
});
