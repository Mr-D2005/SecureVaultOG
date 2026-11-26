const { Sequelize, DataTypes } = require('sequelize');
const dotenv = require('dotenv');
dotenv.config({ path: './config.env' });

let sequelize;

if (process.env.DATABASE_URL) {
  const isPostgres = process.env.DATABASE_URL.startsWith('postgres');
  sequelize = new Sequelize(process.env.DATABASE_URL, {
    dialect: isPostgres ? 'postgres' : 'mysql',
    logging: false,
    dialectOptions: isPostgres ? {
      ssl: { require: true, rejectUnauthorized: false }
    } : {
      ssl: { rejectUnauthorized: false },
      connectTimeout: 8000
    },
    pool: { max: 5, min: 0, acquire: 8000, idle: 8000 }
  });
} else {
  sequelize = new Sequelize(
    process.env.RDS_DB_NAME || 'netravault',
    process.env.RDS_USERNAME || 'admin',
    process.env.RDS_PASSWORD || '',
    {
      host: process.env.RDS_HOSTNAME || 'localhost',
      port: process.env.RDS_PORT || 3306,
      dialect: 'mysql',
      logging: false,
      dialectOptions: {
        ssl: { rejectUnauthorized: false },
        connectTimeout: 6000
      },
      pool: { max: 5, min: 0, acquire: 6000, idle: 6000 }
    }
  );
}



const User = sequelize.define('User', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  email: { type: DataTypes.STRING, unique: true, allowNull: false },
  username: { type: DataTypes.STRING, allowNull: true },
  password: { type: DataTypes.STRING, allowNull: false },
  otp: { type: DataTypes.STRING, allowNull: true },
  otpExpiry: { type: DataTypes.DATE, allowNull: true }
}, { timestamps: true, freezeTableName: true });

// --- EncryptedData Model (Audit Trail for Encrypted Messages/Files) ---
const EncryptedData = sequelize.define('EncryptedData', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  userId: { type: DataTypes.UUID, allowNull: true },
  action: { type: DataTypes.STRING, allowNull: false }, // 'ENCRYPT_MESSAGE' | 'ENCRYPT_FILE'
  target: { type: DataTypes.STRING, allowNull: false }, // Name or Hash
  ciphertext: { type: DataTypes.TEXT('long'), allowNull: true }, // Encrypted payload
  sealedKey: { type: DataTypes.TEXT, allowNull: true }, // KMS-sealed AES key
  iv: { type: DataTypes.TEXT, allowNull: true }, // Init vector
  s3_url: { type: DataTypes.STRING, allowNull: true }, // Deprecated but kept for compatibility
  status: { type: DataTypes.STRING, defaultValue: 'VERIFIED' }
}, { timestamps: true, freezeTableName: true });

// --- ThreatScan Model (Forensic Analysis Persistence) ---
const ThreatScan = sequelize.define('ThreatScan', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  targetUrl: { type: DataTypes.STRING, allowNull: false },
  hostname: { type: DataTypes.STRING, allowNull: false },
  riskScore: { type: DataTypes.INTEGER, defaultValue: 0 },
  isSuspicious: { type: DataTypes.BOOLEAN, defaultValue: false },
  threatReason: { type: DataTypes.STRING, allowNull: true },
  logs: { type: DataTypes.JSON, allowNull: true },
  tarpitActivated: { type: DataTypes.BOOLEAN, defaultValue: false },
  trapUrl: { type: DataTypes.STRING, allowNull: true }
}, { timestamps: true, freezeTableName: true });

// --- CovertDrop Model (PEC v2 Exfiltration Dead Drop) ---
const CovertDrop = sequelize.define('CovertDrop', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  s3_url: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.STRING, defaultValue: 'PENDING' },
  temporal_bits: { type: DataTypes.STRING, allowNull: true }
}, { timestamps: true, freezeTableName: true });

const initDB = async () => {
  console.log('--- [IDENTITY LEDGER PULSE: INITIATING CONNECT...] ---');
  sequelize.authenticate()
    .then(async () => {
      try {
        await CovertDrop.sync({ alter: true });
        console.log('--- [CovertDrop TABLE VERIFIED] ---');
      } catch (e) {
        console.warn('--- [CovertDrop SYNC WARNING] ---', e.message);
      }
      
      try {
        await sequelize.sync({ alter: true });
      } catch (e) {
        console.warn('--- [GLOBAL SYNC WARNING: SOME TABLES MAY NOT HAVE ALTERED] ---', e.message);
      }
      
      console.log('--- [IDENTITY LEDGER PULSE NOMINAL: DATABASE LINK ACTIVE] ---');
    })
    .catch(err => {
      console.warn('--- [LEDGER WARNING: REMOTE DB OFFLINE - RUNNING WITH AUTH FALLBACK ENGINE] ---', err.message);
    });
};



module.exports = { sequelize, User, EncryptedData, ThreatScan, CovertDrop, initDB };
