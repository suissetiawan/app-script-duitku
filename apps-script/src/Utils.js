/**
 * Suis Finance Tracker - Utilities
 * Money, Dates (Asia/Jakarta), and Stable IDs.
 */

const TIMEZONE = 'Asia/Jakarta';

const Utils = {
  /**
   * Money Utilities
   * All money in Suis Finance is strictly integer IDR. Never use floating-point arithmetic.
   */
  Money: {
    /**
     * Ensure integer IDR. Throws if invalid or negative.
     */
    toIntegerIdr(value) {
      if (typeof value === 'number') {
        if (!Number.isFinite(value) || !Number.isInteger(value)) {
          throw new Error(`Amount must be an integer: ${value}`);
        }
        if (value <= 0) {
          throw new Error(`Amount must be a positive integer: ${value}`);
        }
        return value;
      }

      if (typeof value === 'string') {
        const cleaned = value.trim();
        // Check if string is a shorthand like '35rb', '1,5 juta', '250k'
        const parsed = Utils.Money.parseShorthandIdr(cleaned);
        if (parsed !== null) {
          return parsed;
        }

        // Direct digits only or formatted digits (e.g. 35.000, 35000)
        const digitsOnly = cleaned.replace(/[^\d]/g, '');
        if (!digitsOnly) {
          throw new Error(`Invalid money string: ${value}`);
        }
        const num = parseInt(digitsOnly, 10);
        if (num <= 0) {
          throw new Error(`Amount must be a positive integer: ${value}`);
        }
        return num;
      }

      throw new Error(`Invalid amount type: ${typeof value}`);
    },

    /**
     * Parses Indonesian shorthand currency expressions into integer IDR:
     * - '35rb', '35 rb', '35k', '35 ribu' -> 35000
     * - '1,5 juta', '1.5jt', '1,5jt' -> 1500000
     * - '250 ribu' -> 250000
     * - '500' -> 500
     * Returns integer or null if cannot parse.
     */
    parseShorthandIdr(text) {
      if (!text || typeof text !== 'string') return null;
      const str = text.trim().toLowerCase();

      // Pattern: e.g. "1,5 juta" or "1.5jt" or "2jt"
      const jutaMatch = str.match(/^(\d+(?:[.,]\d+)?)\s*(?:juta|jt)$/);
      if (jutaMatch) {
        const factor = parseFloat(jutaMatch[1].replace(',', '.'));
        if (isNaN(factor) || factor <= 0) return null;
        return Math.round(factor * 1000000);
      }

      // Pattern: e.g. "35rb" or "35 rb" or "35k" or "35 ribu"
      const ribuMatch = str.match(/^(\d+(?:[.,]\d+)?)\s*(?:rb|ribu|k)$/);
      if (ribuMatch) {
        const factor = parseFloat(ribuMatch[1].replace(',', '.'));
        if (isNaN(factor) || factor <= 0) return null;
        return Math.round(factor * 1000);
      }

      // Pattern: e.g. "rp 35.000" or "rp35000" or "35.000"
      const rpMatch = str.match(/^(?:rp\.?\s*)?(\d{1,3}(?:\.\d{3})+)$/);
      if (rpMatch) {
        const num = parseInt(rpMatch[1].replace(/\./g, ''), 10);
        return num > 0 ? num : null;
      }

      // Plain digits: "35000"
      if (/^\d+$/.test(str)) {
        const num = parseInt(str, 10);
        return num > 0 ? num : null;
      }

      return null;
    },

    /**
     * Format IDR integer to human string: "Rp35.000"
     */
    formatIdr(amount) {
      if (typeof amount !== 'number' || !Number.isInteger(amount)) {
        amount = Utils.Money.toIntegerIdr(amount);
      }
      return 'Rp' + amount.toLocaleString('id-ID');
    }
  },

  /**
   * Date & Time Utilities (Asia/Jakarta)
   */
  Dates: {
    getTimezone() {
      return TIMEZONE;
    },

    /**
     * Returns current ISO 8601 string in Asia/Jakarta timezone.
     */
    nowIso() {
      return new Date().toISOString();
    },

    /**
     * Returns current date string in Asia/Jakarta: 'YYYY-MM-DD'
     */
    todayDate() {
      return Utils.Dates.formatDate(new Date());
    },

    /**
     * Formats a Date object or ISO string to 'YYYY-MM-DD' in Asia/Jakarta.
     */
    formatDate(dateInput) {
      const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
      if (isNaN(d.getTime())) {
        throw new Error(`Invalid date input: ${dateInput}`);
      }
      // Use Intl.DateTimeFormat to force Asia/Jakarta timezone
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      });
      return formatter.format(d); // Outputs YYYY-MM-DD
    },

    /**
     * Extracts month string 'YYYY-MM' from date 'YYYY-MM-DD' or Date.
     */
    toMonthString(dateInput) {
      const formatted = Utils.Dates.formatDate(dateInput);
      return formatted.substring(0, 7); // 'YYYY-MM'
    },

    /**
     * Validates date format YYYY-MM-DD.
     */
    isValidDateString(str) {
      if (!str || typeof str !== 'string') return false;
      const match = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!match) return false;
      const year = parseInt(match[1], 10);
      const month = parseInt(match[2], 10);
      const day = parseInt(match[3], 10);
      if (month < 1 || month > 12 || day < 1 || day > 31) return false;
      const d = new Date(Date.UTC(year, month - 1, day));
      return d.getUTCFullYear() === year && (d.getUTCMonth() + 1) === month && d.getUTCDate() === day;
    }
  },

  /**
   * Stable ID Generation (Never use row numbers)
   */
  Ids: {
    generateId(prefix = 'id') {
      const timestamp = Date.now().toString(36);
      const randomPart = Math.random().toString(36).substring(2, 8);
      return `${prefix}_${timestamp}_${randomPart}`;
    },

    transactionId() {
      return Utils.Ids.generateId('txn');
    },

    accountId(name) {
      const slug = name ? name.toLowerCase().replace(/[^a-z0-9]/g, '_').substring(0, 15) : 'acc';
      return Utils.Ids.generateId(`acc_${slug}`);
    },

    categoryId(name) {
      const slug = name ? name.toLowerCase().replace(/[^a-z0-9]/g, '_').substring(0, 15) : 'cat';
      return Utils.Ids.generateId(`cat_${slug}`);
    },

    budgetId(month, categoryId) {
      return `bgt_${month}_${categoryId}`;
    },

    auditId() {
      return Utils.Ids.generateId('audit');
    },

    pendingId() {
      return Utils.Ids.generateId('pending');
    },

    correlationId() {
      return Utils.Ids.generateId('corr');
    }
  }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Utils;
}
