import mysql from 'mysql2/promise';

const CONNECTION_LIMIT = 10;

const CREATE_PHONES_TABLE = `
  CREATE TABLE IF NOT EXISTS phones (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    phone_number VARCHAR(20) NOT NULL,
    phone_model VARCHAR(100) NOT NULL,
    last_updated_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_phones_phone_number (phone_number),
    KEY idx_phones_last_updated_at (last_updated_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
`;

/**
 * @param {{ host: string, port: number, user: string, password: string, database: string }} dbConfig
 * @returns {import('mysql2/promise').Pool}
 */
export function createPool(dbConfig) {
  return mysql.createPool({
    ...dbConfig,
    connectionLimit: CONNECTION_LIMIT,
    waitForConnections: true,
    // Datetimes are stored and read as UTC.
    timezone: 'Z',
  });
}

/**
 * Creates the phones table when it does not exist yet.
 * @param {import('mysql2/promise').Pool} pool
 * @returns {Promise<void>}
 */
export async function ensureSchema(pool) {
  await pool.query(CREATE_PHONES_TABLE);
}
