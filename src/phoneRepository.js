// MySQL reports 1 affected row for an insert and 2 (or 0) for an update on duplicate key.
const INSERTED_AFFECTED_ROWS = 1;
const LIST_LIMIT = 1000;

// VALUES(column) rather than a row alias: MariaDB does not support the alias form.
const UPSERT_PHONE = `
  INSERT INTO phones (phone_number, phone_model, last_updated_at)
  VALUES (?, ?, ?)
  ON DUPLICATE KEY UPDATE
    phone_model = VALUES(phone_model),
    last_updated_at = VALUES(last_updated_at)
`;

const FIND_BY_PHONE_NUMBER = `
  SELECT id, phone_number, phone_model, last_updated_at
  FROM phones
  WHERE phone_number = ?
`;

const FIND_ALL_LATEST_FIRST = `
  SELECT id, phone_number, phone_model, last_updated_at
  FROM phones
  ORDER BY last_updated_at DESC, id DESC
  LIMIT ${LIST_LIMIT}
`;

const DELETE_BY_PHONE_NUMBER = 'DELETE FROM phones WHERE phone_number = ?';
const DELETE_BY_PHONE_NUMBERS = 'DELETE FROM phones WHERE phone_number IN (?)';

/**
 * @typedef {{ id: number, phone_number: string, phone_model: string, last_updated_at: string }} PhoneRecord
 */

/** @returns {PhoneRecord} */
const toPhoneRecord = (row) => ({
  id: row.id,
  phone_number: row.phone_number,
  phone_model: row.phone_model,
  last_updated_at: row.last_updated_at.toISOString(),
});

/**
 * @param {import('mysql2/promise').Pool} pool
 * @returns {{
 *   upsert: (input: { phoneNumber: string, phoneModel: string }) => Promise<PhoneRecord & { created: boolean }>,
 *   findAll: () => Promise<PhoneRecord[]>,
 *   deleteByPhoneNumber: (phoneNumber: string) => Promise<boolean>,
 *   deleteManyByPhoneNumbers: (phoneNumbers: string[]) => Promise<number>,
 * }}
 */
export function createPhoneRepository(pool) {
  return {
    /**
     * Creates the record, or updates model and timestamp when the number already exists.
     * A single atomic statement, so concurrent calls for one number cannot create duplicates.
     */
    async upsert({ phoneNumber, phoneModel }) {
      const [result] = await pool.execute(UPSERT_PHONE, [phoneNumber, phoneModel, new Date()]);
      const [rows] = await pool.execute(FIND_BY_PHONE_NUMBER, [phoneNumber]);
      const row = rows[0];
      if (!row) {
        throw new Error(`Phone record missing after upsert: ${phoneNumber}`);
      }
      return { ...toPhoneRecord(row), created: result.affectedRows === INSERTED_AFFECTED_ROWS };
    },

    /** Removes the record; resolves to false when the number was not stored. */
    async deleteByPhoneNumber(phoneNumber) {
      const [result] = await pool.execute(DELETE_BY_PHONE_NUMBER, [phoneNumber]);
      return result.affectedRows > 0;
    },

    /** Removes every listed record in one statement; resolves to how many existed. */
    async deleteManyByPhoneNumbers(phoneNumbers) {
      if (phoneNumbers.length === 0) return 0;
      // query() (not execute()) expands the array into the IN (...) placeholders, still escaped.
      const [result] = await pool.query(DELETE_BY_PHONE_NUMBERS, [phoneNumbers]);
      return result.affectedRows;
    },

    /** Most recently updated records first, capped at LIST_LIMIT rows. */
    async findAll() {
      const [rows] = await pool.query(FIND_ALL_LATEST_FIRST);
      return rows.map(toPhoneRecord);
    },
  };
}
