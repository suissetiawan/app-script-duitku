/**
 * Suis Finance Tracker - Validators
 * Deterministic business validation for transactions, transfers, categories, and accounts.
 */

function _valGetUtils() {
  if (typeof Utils !== 'undefined') return Utils;
  return typeof require !== 'undefined' ? require('./Utils.js') : null;
}

class ValidationError extends Error {
  constructor(message, code = 'VALIDATION_FAILED', details = []) {
    super(message);
    this.name = 'ValidationError';
    this.code = code;
    this.details = details;
  }
}

const Validators = {
  ValidationError,

  /**
   * Validate a single transaction input before saving to database.
   * @param {Object} txn - The transaction candidate
   * @param {Object} context - { accounts: Map|Array, categories: Map|Array }
   * @returns {Object} validated sanitized transaction object
   */
  validateTransaction(txn, context = {}) {
    const utils = _valGetUtils();
    const errors = [];
    if (!txn || typeof txn !== 'object') {
      throw new ValidationError('Transaction payload must be an object', 'INVALID_PAYLOAD');
    }

    // 1. Validate Type
    const validTypes = ['income', 'expense', 'transfer'];
    const type = txn.type ? String(txn.type).toLowerCase().trim() : '';
    if (!validTypes.includes(type)) {
      errors.push(`Invalid transaction type: "${txn.type}". Must be one of: income, expense, transfer.`);
    }

    // 2. Validate Amount (Integer IDR > 0)
    let amount;
    try {
      amount = utils ? utils.Money.toIntegerIdr(txn.amount) : parseInt(txn.amount, 10);
    } catch (err) {
      errors.push(`Invalid amount: ${err.message}`);
    }

    // 3. Validate Date
    let date = txn.date;
    if (!date) {
      date = utils ? utils.Dates.todayDate() : new Date().toISOString().slice(0, 10);
    } else {
      date = String(date).trim();
      if (!utils || !utils.Dates.isValidDateString(date)) {
        errors.push(`Invalid date: "${txn.date}". Must be YYYY-MM-DD.`);
      }
    }

    // 4. Validate Description
    const description = txn.description ? String(txn.description).trim() : '';
    if (!description) {
      errors.push('Transaction description is mandatory.');
    }

    // Prepare Account & Category Lookup
    const accountsMap = Validators._buildMap(context.accounts, 'account_id');
    const categoriesMap = Validators._buildMap(context.categories, 'category_id');

    // 5. Type-specific Account and Category validations
    const accountId = txn.account_id ? String(txn.account_id).trim() : null;
    const toAccountId = txn.to_account_id ? String(txn.to_account_id).trim() : null;
    const categoryId = txn.category_id ? String(txn.category_id).trim() : null;

    if (type === 'transfer') {
      // Source account
      if (!accountId) {
        errors.push('Source account (account_id) is required for transfer.');
      } else if (accountsMap.size > 0) {
        const acc = accountsMap.get(accountId);
        if (!acc) {
          errors.push(`Source account "${accountId}" does not exist.`);
        } else if (!acc.is_active) {
          errors.push(`Source account "${accountId}" is inactive.`);
        }
      }

      // Destination account
      if (!toAccountId) {
        errors.push('Destination account (to_account_id) is required for transfer.');
      } else if (accountsMap.size > 0) {
        const toAcc = accountsMap.get(toAccountId);
        if (!toAcc) {
          errors.push(`Destination account "${toAccountId}" does not exist.`);
        } else if (!toAcc.is_active) {
          errors.push(`Destination account "${toAccountId}" is inactive.`);
        }
      }

      // Source != Destination
      if (accountId && toAccountId && accountId === toAccountId) {
        errors.push('Transfer source and destination accounts must be different.');
      }
    } else if (type === 'expense' || type === 'income') {
      // Account validation
      if (!accountId) {
        errors.push(`Account (account_id) is required for ${type}.`);
      } else if (accountsMap.size > 0) {
        const acc = accountsMap.get(accountId);
        if (!acc) {
          errors.push(`Account "${accountId}" does not exist.`);
        } else if (!acc.is_active) {
          errors.push(`Account "${accountId}" is inactive.`);
        }
      }

      // Category validation
      if (!categoryId) {
        errors.push(`Category (category_id) is required for ${type}.`);
      } else if (categoriesMap.size > 0) {
        const cat = categoriesMap.get(categoryId);
        if (!cat) {
          errors.push(`Category "${categoryId}" does not exist.`);
        } else if (!cat.is_active) {
          errors.push(`Category "${categoryId}" is inactive.`);
        } else if (cat.category_type !== type) {
          errors.push(`Category "${categoryId}" is for "${cat.category_type}", but transaction is "${type}".`);
        }
      }

      if (toAccountId) {
        errors.push(`to_account_id must be null for ${type}.`);
      }
    }

    // 6. Source Channel validation
    const validChannels = ['slack', 'telegram', 'whatsapp', 'web', 'manual'];
    const channel = txn.source_channel ? String(txn.source_channel).toLowerCase().trim() : 'manual';
    if (!validChannels.includes(channel)) {
      errors.push(`Invalid source_channel: "${txn.source_channel}".`);
    }

    // 7. Status validation
    const validStatuses = ['confirmed', 'reversed', 'needs_review'];
    const status = txn.status ? String(txn.status).toLowerCase().trim() : 'confirmed';
    if (!validStatuses.includes(status)) {
      errors.push(`Invalid status: "${txn.status}".`);
    }

    if (errors.length > 0) {
      throw new ValidationError(`Transaction validation failed: ${errors.join('; ')}`, 'VALIDATION_FAILED', errors);
    }

    return {
      transaction_id: txn.transaction_id || (utils ? utils.Ids.transactionId() : `txn_${Date.now()}`),
      date,
      type,
      category_id: categoryId || '',
      amount,
      account_id: accountId || '',
      to_account_id: toAccountId || '',
      description,
      merchant_name: txn.merchant_name ? String(txn.merchant_name).trim() : '',
      source_channel: channel,
      source_event_id: txn.source_event_id ? String(txn.source_event_id).trim() : '',
      source_message_id: txn.source_message_id ? String(txn.source_message_id).trim() : '',
      receipt_file_id: txn.receipt_file_id ? String(txn.receipt_file_id).trim() : '',
      status,
      confidence: typeof txn.confidence === 'number' ? txn.confidence : 1.0,
      created_at: txn.created_at || (utils ? utils.Dates.nowIso() : new Date().toISOString()),
      updated_at: txn.updated_at || (utils ? utils.Dates.nowIso() : new Date().toISOString()),
      reversed_by_transaction_id: txn.reversed_by_transaction_id || '',
      notes: txn.notes ? String(txn.notes).trim() : ''
    };
  },

  /**
   * Helper to convert Array or Map of entities to a Map keyed by idField.
   */
  _buildMap(collection, idField) {
    if (!collection) return new Map();
    if (collection instanceof Map) return collection;
    const map = new Map();
    if (Array.isArray(collection)) {
      collection.forEach(item => {
        if (item && item[idField]) {
          map.set(item[idField], item);
        }
      });
    }
    return map;
  }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Validators;
}
