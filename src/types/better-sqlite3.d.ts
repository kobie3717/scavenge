// Type declarations for better-sqlite3
declare module 'better-sqlite3' {
  namespace Database {
    interface Database {
      prepare(sql: string): Statement;
      exec(sql: string): void;
      pragma(pragma: string, options?: any): any;
      close(): void;
      transaction<T extends (...args: any[]) => any>(fn: T): T;
    }

    interface Statement {
      run(...params: any[]): RunResult;
      get(...params: any[]): any;
      all(...params: any[]): any[];
    }

    interface RunResult {
      changes: number;
      lastInsertRowid: number | bigint;
    }
  }

  interface DatabaseConstructor {
    new (filename: string, options?: any): Database.Database;
    (filename: string, options?: any): Database.Database;
    Database: typeof Database;
  }

  const Database: DatabaseConstructor;
  export = Database;
}
