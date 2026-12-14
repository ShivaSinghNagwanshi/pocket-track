const { Resend } = require('resend');

/**
 * Send a 6-digit OTP verification email via Resend.
 * Falls back to console logging when RESEND_API_KEY is not configured (local dev).
 *
 * @param {Object} params
 * @param {string} params.to - Recipient email address
 * @param {string} params.otp - 6-digit numeric OTP code
 * @param {'signup'|'login'} params.purpose - Purpose of the OTP
 * @returns {Promise<{sent: boolean, devMode: boolean, provider: string, id?: string|null, message?: string}>}
 */
async function sendOtpEmail({ to, otp, purpose }) {
  const from = process.env.RESEND_FROM_EMAIL || 'PocketTrack <onboarding@resend.dev>';
  const apiKey = process.env.RESEND_API_KEY;
  const actionLabel = purpose === 'signup' ? 'Verify your email to sign up' : 'Sign in to your account';
  const subject =
    purpose === 'signup'
      ? `PocketTrack Verification Code: ${otp}`
      : `PocketTrack Sign-In Code: ${otp}`;

  if (!apiKey) {
    console.log('\n==================================================');
    console.log(`📧 [DEV MODE - Email Console Fallback]`);
    console.log(`   To:      ${to}`);
    console.log(`   Purpose: ${purpose}`);
    console.log(`   OTP:     ${otp}`);
    console.log(`   Expires: 10 minutes`);
    console.log('==================================================\n');

    return {
      sent: true,
      devMode: true,
      provider: 'console',
      message: 'RESEND_API_KEY is not set; OTP logged to server console.'
    };
  }

  const resend = new Resend(apiKey);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px; background-color: #f8fafc; color: #0f172a; border-radius: 12px;">
      <div style="background-color: #ffffff; padding: 32px 24px; border-radius: 10px; border: 1px solid #e2e8f0;">
        <h2 style="margin: 0 0 8px; font-size: 20px; font-weight: 700; color: #0f172a;">PocketTrack</h2>
        <p style="margin: 0 0 24px; font-size: 14px; color: #475569;">${actionLabel}</p>
        <div style="background-color: #f1f5f9; border-radius: 8px; padding: 20px; text-align: center; margin-bottom: 24px;">
          <span style="font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #0f172a; font-family: monospace;">${otp}</span>
        </div>
        <p style="margin: 0 0 8px; font-size: 13px; color: #475569;">
          Enter this 6-digit verification code to continue. It expires in <strong>10 minutes</strong>.
        </p>
        <p style="margin: 0; font-size: 12px; color: #94a3b8;">
          If you did not request this code, you can safely ignore this email.
        </p>
      </div>
    </div>
  `.trim();

  const text = `PocketTrack - ${actionLabel}\n\nYour 6-digit verification code is: ${otp}\n\nThis code expires in 10 minutes. If you did not request this code, please ignore this email.`;

  const { data, error } = await resend.emails.send({
    from,
    to: [to],
    subject,
    html,
    text
  });

  if (error) {
    throw new Error(error.message || 'Failed to send verification email via Resend.');
  }

  return {
    sent: true,
    devMode: false,
    provider: 'resend',
    id: data && data.id ? data.id : null
  };
}

module.exports = { sendOtpEmail };
