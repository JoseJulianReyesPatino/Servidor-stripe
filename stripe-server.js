/**
 * Servidor Express para manejar Stripe Payments
 * Versión PRODUCCIÓN - Configurado para Render
 * Ejecutar: node stripe-server.js
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const { createClient } = require('@supabase/supabase-js');

// ============================================
// VALIDACIÓN DE VARIABLES DE ENTORNO (CRÍTICO)
// ============================================
console.log('🚀 Iniciando servidor de Stripe...');
console.log('📋 Verificando variables de entorno...');

// Verificar Stripe
if (!process.env.STRIPE_SECRET_KEY) {
  console.error('❌ ERROR CRÍTICO: STRIPE_SECRET_KEY no está definida');
  console.error('🔍 Debes configurar esta variable en Render');
  process.exit(1);
}

// Verificar Supabase
if (!process.env.SUPABASE_URL) {
  console.error('❌ ERROR CRÍTICO: SUPABASE_URL no está definida');
  console.error('🔍 Debes configurar esta variable en Render');
  process.exit(1);
}

if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('❌ ERROR CRÍTICO: SUPABASE_SERVICE_ROLE_KEY no está definida');
  console.error('🔍 Debes configurar esta variable en Render');
  process.exit(1);
}

console.log('✅ Variables de entorno verificadas correctamente');

// ============================================
// INICIALIZACIÓN DE SERVICIOS
// ============================================
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const supabase = createClient(
  process.env.SUPABASE_URL, 
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const app = express();
const PORT = process.env.PORT || 3001;

// ============================================
// CONFIGURACIÓN CORS MEJORADA PARA PRODUCCIÓN
// ============================================
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

console.log('🔒 Orígenes CORS configurados:', allowedOrigins.length ? allowedOrigins : 'NINGUNO (solo localhost en desarrollo)');

const corsOptions = {
  origin: function (origin, callback) {
    // 1. PERMITIR APPS MÓVILES (no tienen origen)
    if (!origin) {
      return callback(null, true);
    }

    // 2. MODO DESARROLLO - permitir localhost
    if (process.env.NODE_ENV !== 'production') {
      if (origin.includes('localhost') || 
          origin.includes('127.0.0.1') || 
          origin.includes('192.168')) {
        return callback(null, true);
      }
    }

    // 3. MODO PRODUCCIÓN - solo orígenes permitidos
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    // 4. RECHAZAR CUALQUIER OTRO ORIGEN
    console.log('🚫 Bloqueado por CORS:', origin);
    callback(new Error('No autorizado por CORS'));
  },
  optionsSuccessStatus: 200,
};

// Middlewares
app.use(cors(corsOptions));
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));

// ============================================
// RUTAS DE DIAGNÓSTICO
// ============================================

/**
 * GET /health
 * Verificar que el servidor está vivo
 */
app.get('/health', (req, res) => {
  res.json({ 
    status: '✅ Servidor Stripe activo',
    environment: process.env.NODE_ENV || 'development',
    timestamp: new Date().toISOString(),
    version: '1.0.0-produccion'
  });
});

/**
 * GET /test-config
 * Verificar configuración (útil para debugging)
 */
app.get('/test-config', (req, res) => {
  res.json({
    success: true,
    environment: process.env.NODE_ENV,
    cors_origins: allowedOrigins,
    has_stripe_key: !!process.env.STRIPE_SECRET_KEY,
    stripe_key_type: process.env.STRIPE_SECRET_KEY?.startsWith('sk_live') ? 'produccion' : 'prueba',
    has_supabase: !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
    supabase_url: process.env.SUPABASE_URL ? '✓ configurada' : '✗ faltante',
    port: PORT,
    timestamp: new Date().toISOString()
  });
});

// ============================================
// RUTAS DE STRIPE
// ============================================

/**
 * POST /create-payment-intent
 * Crea un Payment Intent en Stripe
 */
app.post('/create-payment-intent', async (req, res) => {
  try {
    const { amount, currency = 'mxn', description, customer_email } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({ 
        success: false, 
        error: 'Monto inválido' 
      });
    }

    console.log(`💳 Creando payment intent por $${amount/100} ${currency}`);

    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(amount),
      currency: currency.toLowerCase(),
      description: description || 'Compra en PAPPIRO',
      receipt_email: customer_email,
      payment_method_types: ['card'],
      metadata: {
        order_source: 'mobile_app',
        app_version: '1.0.0',
        environment: process.env.NODE_ENV || 'development'
      }
    });

    console.log(`✅ Payment Intent creado: ${paymentIntent.id}`);

    res.json({
      success: true,
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      amount: paymentIntent.amount,
      status: paymentIntent.status
    });
  } catch (error) {
    console.error('❌ Error creando Payment Intent:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Error creando payment intent',
      code: error.code
    });
  }
});

/**
 * POST /confirm-payment
 * Confirma el pago usando un token de tarjeta
 */
app.post('/confirm-payment', async (req, res) => {
  try {
    const { payment_intent_id, token, cardholder_name } = req.body;

    if (!payment_intent_id || !token) {
      return res.status(400).json({ 
        success: false, 
        error: 'Faltan parámetros requeridos' 
      });
    }

    console.log(`💳 Confirmando pago: ${payment_intent_id}`);

    const paymentIntent = await stripe.paymentIntents.confirm(payment_intent_id, {
      payment_method: token
    });

    console.log(`✅ Pago confirmado: ${paymentIntent.id} - Estado: ${paymentIntent.status}`);

    res.json({
      success: true,
      paymentIntentId: paymentIntent.id,
      status: paymentIntent.status,
      clientSecret: paymentIntent.client_secret,
      amount: paymentIntent.amount,
      amountReceived: paymentIntent.amount_received
    });
  } catch (error) {
    console.error('❌ Error confirmando pago:', error);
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
 */
app.post('/create-payment-method', async (req, res) => {
  try {
    const { type = 'card', card, billing_details } = req.body;

    if (!card || !billing_details?.name) {
      return res.status(400).json({ 
        success: false, 
        error: 'Datos de tarjeta incompletos' 
      });
    }

    console.log(`💳 Creando método de pago para: ${billing_details.name}`);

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

    console.log(`✅ Método de pago creado: ${paymentMethod.id}`);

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
    console.error('❌ Error creando Payment Method:', error);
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

    console.log(`🔍 Consultando payment intent: ${payment_intent_id}`);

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
    console.error('❌ Error obteniendo Payment Intent:', error);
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
      return res.status(400).json({ 
        success: false, 
        error: 'payment_intent_id requerido' 
      });
    }

    console.log(`🗑️ Cancelando payment intent: ${payment_intent_id}`);

    const paymentIntent = await stripe.paymentIntents.cancel(payment_intent_id, {
      cancellation_reason: cancellation_reason || 'requested_by_customer'
    });

    console.log(`✅ Payment intent cancelado: ${payment_intent_id}`);

    res.json({
      success: true,
      paymentIntentId: paymentIntent.id,
      status: paymentIntent.status
    });
  } catch (error) {
    console.error('❌ Error cancelando pago:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /upload-image
 * Sube una imagen a Supabase Storage
 */
app.post('/upload-image', async (req, res) => {
  try {
    const { fileName, fileBase64, mimeType } = req.body;

    if (!fileBase64 || !fileName) {
      return res.status(400).json({ 
        success: false, 
        error: 'fileName y fileBase64 requeridos' 
      });
    }

    console.log(`📤 Subiendo imagen: ${fileName}`);

    const buffer = Buffer.from(fileBase64, 'base64');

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

    console.log(`✅ Imagen subida: ${fileName}`);

    const { data: publicUrlData } = supabase.storage
      .from('Imagenes')
      .getPublicUrl(fileName);

    res.json({
      success: true,
      url: publicUrlData.publicUrl,
      fileName: fileName
    });
  } catch (error) {
    console.error('❌ Error en /upload-image:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Error en servidor'
    });
  }
});

// ============================================
// MANEJO DE ERRORES GLOBAL
// ============================================
app.use((err, req, res, next) => {
  console.error('❌ Error no manejado:', err);
  res.status(500).json({
    success: false,
    error: err.message || 'Error interno del servidor'
  });
});

// ============================================
// INICIO DEL SERVIDOR
// ============================================
app.listen(PORT, '0.0.0.0', () => {
  console.log('\n' + '='.repeat(50));
  console.log('🚀 SERVIDOR STRIPE INICIADO CORRECTAMENTE');
  console.log('='.repeat(50));
  console.log(`📡 Puerto: ${PORT}`);
  console.log(`🌍 Entorno: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🔑 Stripe: ${process.env.STRIPE_SECRET_KEY?.startsWith('sk_live') ? 'PRODUCCIÓN' : 'PRUEBA'}`);
  console.log(`💾 Supabase: ${process.env.SUPABASE_URL ? '✓ Conectado' : '✗ Error'}`);
  console.log(`🌐 URL pública: https://servidor-stripe-z690.onrender.com`);
  console.log(`🏥 Health check: GET /health`);
  console.log(`🔧 Test config: GET /test-config`);
  console.log(`🔒 CORS orígenes: ${allowedOrigins.length ? allowedOrigins.join(', ') : 'localhost (desarrollo)'}`);
  console.log('='.repeat(50) + '\n');
});
