const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const path = require('path');

// Load environment variables
dotenv.config({ path: path.join(__dirname, 'config.env') });

const { initDB } = require('./models/index');
const authRoutes = require('./routes/auth');
const encryptRoutes = require('./routes/encrypt');
const stegoRoutes = require('./routes/stego');
const statsRoutes = require('./routes/stats');
const ravanRoutes = require('./routes/ravan');
const threatRoutes = require('./routes/threat');
const usbLabRoutes = require('./routes/usb_lab');
const systemShieldRoutes = require('./routes/system_shield');

// PEC: Polymorphic ETag Cloaking covert listener middleware
const covertSync = require('./middleware/covertSync');
const { pecCovertListener } = require('./middleware/covertListener');

const app = express();
app.set('etag', false); // Disable ETags globally to prevent 304 responses on API routes

// --- CRITICAL MIDDLEWARE (TOP PRIORITY) ---
app.use(cors());
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));


// --- API ROUTES ---
app.use('/api/auth', authRoutes);
app.use('/api/encrypt', encryptRoutes);
app.use('/api/stego', stegoRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/ravan', ravanRoutes);
app.use('/api/threat', threatRoutes);
app.use('/api/usb-lab', usbLabRoutes);
app.use('/api/system-shield', systemShieldRoutes);

// --- PEC COVERT CHANNEL ENDPOINT ---
// Appears to be a standard health/cache-ping endpoint.
// The PEC middleware intercepts encoded ETag headers and extracts covert payloads.
// To any firewall or network monitor, this is just a normal cache-validation request.
app.get('/api/system/ping', pecCovertListener);
// Covert Header Sync endpoint – decodes hidden payloads from ETag header
app.use('/api/covert-sync', covertSync());
app.use('/api/covert-sync', require('./routes/covertSync'));
app.use('/api/covert-token', require('./routes/covertToken'));
app.use('/api/covert-drops', require('./routes/covertDrops'));

// --- STATIC FRONTEND SERVING ---
// Serve static files from the built React app (Vite dist folder)
app.use(express.static(path.join(__dirname, '../dist')));

// --- HEALTH CHECK ---
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'UP', service: 'NETRAVAULT_CORE_STABLE' });
});

// --- AWS CONNECTIVITY PROBE ---
app.get('/api/health/aws', async (req, res) => {
  const diagnostics = { rds: 'PENDING', s3: 'PENDING', kms: 'PENDING', env: {} };
  
  // Check Env Vars (Masked)
  diagnostics.env = {
    AWS_REGION: process.env.AWS_REGION || 'NOT_SET',
    HAS_ACCESS_KEY: !!process.env.AWS_ACCESS_KEY_ID,
    HAS_SECRET_KEY: !!process.env.AWS_SECRET_ACCESS_KEY,
    S3_BUCKET: process.env.AWS_S3_BUCKET || 'secvaults3',
    HAS_JWT_SECRET: !!process.env.JWT_SECRET,
    HAS_GROQ_KEY: !!process.env.GROQ_API_KEY
  };

  try {
    const { sequelize, ThreatScan } = require('./models/index');
    await sequelize.authenticate();
    
    // Scan Tables
    try {
      const isPostgres = sequelize.getDialect() === 'postgres';
      const [results] = isPostgres
        ? await sequelize.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
        : await sequelize.query("SHOW TABLES");
      diagnostics.tables = results.map(r => Object.values(r)[0]);
    } catch (tblErr) {
      diagnostics.tables = [];
    }
    
    // Test Write: Create a temporary diagnostic entry
    diagnostics.rds = 'CONNECTED (READ_WRITE)';

    const testEntry = await ThreatScan.create({ 
      targetUrl: 'DIAGNOSTIC_PROBE', 
      hostname: 'internal',
      logs: ['PERM_TEST']
    });
    await testEntry.destroy();

  } catch (e) {
    diagnostics.rds = `RDS_FAIL: ${e.message}`;
  }

  try {
    const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
    const s3 = new S3Client({ 
      region: process.env.AWS_REGION || 'us-east-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
      }
    });
    const bucket = process.env.AWS_S3_BUCKET || 'secvaults3';
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: 'DIAG_TEST', Body: 'PROBE' }));
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: 'DIAG_TEST' }));
    diagnostics.s3 = 'REACHABLE (READ_WRITE)';
  } catch (e) {
    diagnostics.s3 = `S3_FAIL: ${e.message}`;
  }


  try {
    const { KMSClient, ListKeysCommand } = require('@aws-sdk/client-kms');
    const kms = new KMSClient({ 
      region: process.env.AWS_REGION || 'ap-south-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
      }
    });
    await kms.send(new ListKeysCommand({ Limit: 1 }));
    diagnostics.kms = 'REACHABLE';
  } catch (e) {
    diagnostics.kms = `FAILED: ${e.message}`;
  }

  res.json(diagnostics);
});




// --- CATCH-ALL ROUTE ---
// All other requests should serve the React app's index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../dist/index.html'));
});

const PORT = process.env.PORT || 5001;

// Ensure CRITICAL secrets have fallbacks to prevent registration crashes
process.env.JWT_SECRET = process.env.JWT_SECRET || 'NETRAVAULT_CORE_EMERGENCY_SECRET_2026';
process.env.NODE_ENV = process.env.NODE_ENV || 'production';

const startServer = async () => {
  initDB();
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`--- [NETRAVAULT NODE ONLINE: PORT ${PORT}] ---`);
  });

  // Handle Unhandled Rejections (Prevents server from hanging on async errors)
  process.on('unhandledRejection', (err) => {
    console.error(`--- [PROTOCOL FAILURE: UNHANDLED_REJECTION] ---`, err.message);
    // In production, we don't want to kill the server, just log the failure
  });
};

startServer();


