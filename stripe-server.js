/**
 * Servidor Express para manejar Stripe Payments
 * Ejecutar: node backend/stripe-server.js
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY || 'sk_test_51SsWccPtFqcuTlFAzNrbcV7OIFRwce5StllpHLybPhPfdqwBjOBvrwe9vp3hxZZK7bMIo0afpDEBwbioMO0hxsgw006dQI4FBt');
const bodyParser = require('body-parser');
const { createClient } = require('@supabase/supabase-js');

const app = express();

// Inicializar Supabase Admin (usa la clave de servicio con permisos completos)
const supabaseUrl = process.env.SUPABASE_URL || 'https://ujdhhopoqwqvhtdvjvyd.supabase.co';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVqZGhob3BvcXdxdmh0ZHZqdnlkIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTczMzAxODM4MiwiZXhwIjo0ODg2NjE4MzgyfQ.tKe7oLgdkv35-2o0w8qqVYFr6gKMOPRhxY9_9l5pAHU';

const supabase = createClient(supabaseUrl, supabaseServiceKey);
const PORT = process.env.PORT || 3001;

// Middleware
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const corsOptions = {
  origin: function (origin, callback) {
    if (!origin) return callback(null, true); // allow non-browser clients (curl, Postman, device)
    // Permitir localhost y 127.0.0.1 para desarrollo
    if (!origin || origin.includes('localhost') || origin.includes('127.0.0.1') || origin.includes('192.168')) {
      return callback(null, true);
    }
    // Si hay origenes permitidos configurados, verificar también esos
    if (allowedOrigins.length === 0 || allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  optionsSuccessStatus: 200,
};

app.use(cors(corsOptions));
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'Servidor Stripe activo' });
});

/**
 * POST /create-payment-intent
 * Crea un Payment Intent en Stripe
 * 
 * Body:
 * {
 *   amount: number (en centavos, ej: 1000 = $10.00)
 *   currency: string (ej: 'mxn')
 *   description: string (ej: 'Compra en PAPPIRO')
 *   customer_email?: string
 * }
 */
app.post('/create-payment-intent', async (req, res) => {
  try {
    const { amount, currency = 'mxn', description, customer_email } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: 'Monto inválido' });
    }

    // Restringir a métodos de pago 'card' para evitar métodos que redirigen
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(amount), // Convertir a centavos si es necesario
      currency: currency.toLowerCase(),
      description: description || 'Compra en PAPPIRO',
      receipt_email: customer_email,
      payment_method_types: ['card'],
      metadata: {
        order_source: 'mobile_app',
        app_version: '1.0.0'
      }
    });

    res.json({
      success: true,
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      amount: paymentIntent.amount,
      status: paymentIntent.status
    });
  } catch (error) {
    console.error('Error creando Payment Intent:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Error creando payment intent'
    });
  }
});

/**
 * POST /confirm-payment
 * Confirma el pago usando un token de tarjeta
 * 
 * Body:
 * {
 *   payment_intent_id: string
 *   token: string (Stripe token)
 *   cardholder_name?: string
 * }
 */
app.post('/confirm-payment', async (req, res) => {
  try {
    const { payment_intent_id, token, cardholder_name } = req.body;

    if (!payment_intent_id || !token) {
      return res.status(400).json({ error: 'Faltan parámetros requeridos' });
    }

    // Confirmar el payment intent con el token
    const paymentIntent = await stripe.paymentIntents.confirm(payment_intent_id, {
      payment_method: token
    });

    res.json({
      success: true,
      paymentIntentId: paymentIntent.id,
      status: paymentIntent.status,
      clientSecret: paymentIntent.client_secret,
      amount: paymentIntent.amount,
      amountReceived: paymentIntent.amount_received
    });
  } catch (error) {
    console.error('Error confirmando pago:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Error confirmando pago',
      code: error.code
    });
  }
});

/**
 * POST /create-payment-method
 * Crea un Payment Method en Stripe
 * 
 * Body:
 * {
 *   type: 'card',
 *   card: {
 *     number: string
 *     exp_month: number
 *     exp_year: number
 *     cvc: string
 *   },
 *   billing_details: {
 *     name: string
 *     email?: string
 *   }
 * }
 */
app.post('/create-payment-method', async (req, res) => {
  try {
    const { type = 'card', card, billing_details } = req.body;

    if (!card || !billing_details?.name) {
      return res.status(400).json({ error: 'Datos de tarjeta incompletos' });
    }

    const paymentMethod = await stripe.paymentMethods.create({
      type: type,
      card: {
        number: card.number.replace(/\s/g, ''),
        exp_month: parseInt(card.exp_month),
        exp_year: parseInt(card.exp_year),
        cvc: card.cvc
      },
      billing_details: {
        name: billing_details.name,
        email: billing_details.email
      }
    });

    res.json({
      success: true,
      paymentMethodId: paymentMethod.id,
      type: paymentMethod.type,
      card: {
        brand: paymentMethod.card.brand,
        last4: paymentMethod.card.last4,
        exp_month: paymentMethod.card.exp_month,
        exp_year: paymentMethod.card.exp_year
      }
    });
  } catch (error) {
    console.error('Error creando Payment Method:', error);
    res.status(400).json({
      success: false,
      error: error.message || 'Error creando método de pago',
      code: error.code
    });
  }
});

/**
 * GET /payment-intent/:payment_intent_id
 * Obtiene el estado de un Payment Intent
 */
app.get('/payment-intent/:payment_intent_id', async (req, res) => {
  try {
    const { payment_intent_id } = req.params;

    const paymentIntent = await stripe.paymentIntents.retrieve(payment_intent_id);

    res.json({
      success: true,
      paymentIntentId: paymentIntent.id,
      status: paymentIntent.status,
      amount: paymentIntent.amount,
      amountReceived: paymentIntent.amount_received,
      currency: paymentIntent.currency,
      lastPaymentError: paymentIntent.last_payment_error
    });
  } catch (error) {
    console.error('Error obteniendo Payment Intent:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /cancel-payment
 * Cancela un Payment Intent
 */
app.post('/cancel-payment', async (req, res) => {
  try {
    const { payment_intent_id, cancellation_reason } = req.body;

    if (!payment_intent_id) {
      return res.status(400).json({ error: 'payment_intent_id requerido' });
    }

    const paymentIntent = await stripe.paymentIntents.cancel(payment_intent_id, {
      cancellation_reason: cancellation_reason || 'requested_by_customer'
    });

    res.json({
      success: true,
      paymentIntentId: paymentIntent.id,
      status: paymentIntent.status
    });
  } catch (error) {
    console.error('Error cancelando pago:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /upload-image
 * Sube una imagen a Supabase Storage usando permisos de admin
 * Body: FormData con file
 */
app.post('/upload-image', async (req, res) => {
  try {
    // Para recibir archivos como base64 en JSON
    const { fileName, fileBase64, mimeType } = req.body;

    if (!fileBase64 || !fileName) {
      return res.status(400).json({ error: 'fileName y fileBase64 requeridos' });
    }

    // Convertir base64 a Buffer
    const buffer = Buffer.from(fileBase64, 'base64');

    console.log(`📤 Subiendo imagen al backend: ${fileName}`);

    // Subir a Supabase Storage con permisos de admin
    const { data, error } = await supabase.storage
      .from('Imagenes')
      .upload(fileName, buffer, {
        contentType: mimeType || 'image/jpeg',
        cacheControl: '3600',
        upsert: true
      });

    if (error) {
      console.error('❌ Error subiendo imagen:', error);
      return res.status(500).json({ 
        success: false, 
        error: error.message || 'Error subiendo imagen'
      });
    }

    console.log(`✓ Imagen subida: ${fileName}`);

    // Obtener URL pública
    const { data: publicUrlData } = supabase.storage
      .from('Imagenes')
      .getPublicUrl(fileName);

    res.json({
      success: true,
      url: publicUrlData.publicUrl,
      fileName: fileName
    });
  } catch (error) {
    console.error('Error en /upload-image:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Error en servidor'
    });
  }
});

// Manejo de errores global
app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(500).json({
    success: false,
    error: err.message || 'Error interno del servidor'
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`✅ Servidor Stripe ejecutándose en puerto ${PORT}`);
  console.log(`📍 URLs accesibles:`);
  console.log(`   - Local:   http://localhost:${PORT}`);
  console.log(`   - LAN:     http://<tu-ip-local>:${PORT}`);
  console.log(`   - ngrok:   https://tu-ngrok-url.ngrok.io`);
  console.log(`✔️  Health check: GET http://localhost:${PORT}/health`);
  console.log(`🔒 CORS: ${allowedOrigins.length ? 'Orígenes configurados: ' + allowedOrigins.join(', ') : 'Permitir localhost/127.0.0.1/192.168.*'}`);
  console.log(`\n⚙️  Configura en tus apps:`);
  console.log(`   - MovilAntesStripe/.env.local: EXPO_PUBLIC_STRIPE_BACKEND_URL=http://localhost:3001`);
  console.log(`   - Dashboard/.env.local:        VITE_STRIPE_BACKEND_URL=http://localhost:3001`);
  console.log(`\n💡 Para desarrollo remoto, usa tu IP local en lugar de localhost`);
});
