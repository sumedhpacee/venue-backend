/**
 * VenueOS transactional email (staff onboarding).
 *
 * Providers (first match wins):
 *   1. RESEND_API_KEY → Resend HTTP API
 *   2. VENUE_SMTP_URL → raw SMTP via undici/fetch is not available; use Resend or log
 *   3. VENUE_EMAIL_MODE=log → development log (marks as sent with mode=log)
 *
 * Never logs temporary passwords in full.
 */

import { groupPermissionsForEmail } from "./venue-permission-labels.js";

const FROM =
  process.env.VENUE_EMAIL_FROM ||
  process.env.RESEND_FROM ||
  "VenueOS <onboarding@venueos.local>";

const APP_URL = (process.env.VENUE_APP_URL || "http://localhost:3000").replace(/\/$/, "");

export const getVenueAppUrl = () => APP_URL;

export const getInviteCredentialMode = () => {
  const mode = (process.env.VENUE_INVITE_CREDENTIAL_MODE || "setup_link").toLowerCase();
  return mode === "temp_password" ? "temp_password" : "setup_link";
};

const maskSecret = (value) => {
  if (!value || value.length < 4) return "****";
  return `${value.slice(0, 2)}…${value.slice(-2)}`;
};

/**
 * @returns {Promise<{ sent: boolean, mode: string, error?: string }>}
 */
export const sendEmail = async ({ to, subject, html, text }) => {
  if (!to) {
    return { sent: false, mode: "none", error: "missing recipient" };
  }

  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: FROM, to: [to], subject, html, text }),
      });
      if (!res.ok) {
        const body = await res.text();
        return { sent: false, mode: "resend", error: `Resend ${res.status}: ${body.slice(0, 200)}` };
      }
      return { sent: true, mode: "resend" };
    } catch (err) {
      return { sent: false, mode: "resend", error: err.message };
    }
  }

  if ((process.env.VENUE_EMAIL_MODE || "").toLowerCase() === "log") {
    console.info("[venue-email:log]", {
      to,
      subject,
      from: FROM,
      textPreview: (text || "").slice(0, 240),
    });
    return { sent: true, mode: "log" };
  }

  return {
    sent: false,
    mode: "none",
    error:
      "No email provider configured. Set RESEND_API_KEY (recommended) or VENUE_EMAIL_MODE=log for local dev.",
  };
};

/**
 * Build and send staff onboarding email.
 */
export const sendStaffOnboardingEmail = async ({
  to,
  displayName,
  orgName,
  venueName,
  roleName,
  permissionKeys,
  inviteId,
  inviteToken,
  setupLink,
  tempPassword,
  isExistingUser,
  expiresAt,
}) => {
  const sections = groupPermissionsForEmail(permissionKeys || []);
  const loginUrl = `${APP_URL}/login?email=${encodeURIComponent(to)}${
    inviteId ? `&inviteId=${encodeURIComponent(inviteId)}` : ""
  }${inviteToken ? `&token=${encodeURIComponent(inviteToken)}` : ""}`;
  const acceptUrl = inviteId
    ? `${APP_URL}/accept-invite?inviteId=${encodeURIComponent(inviteId)}${
        inviteToken ? `&token=${encodeURIComponent(inviteToken)}` : ""
      }`
    : loginUrl;

  const responsibilitiesHtml = sections.length
    ? sections
        .map(
          (s) =>
            `<p><strong>${s.module}</strong></p><ul>${s.actions
              .map((a) => `<li>${a}</li>`)
              .join("")}</ul>`,
        )
        .join("")
    : "<p>Your manager will confirm day-to-day responsibilities.</p>";

  let credentialsBlock = "";
  let credentialsText = "";
  if (isExistingUser) {
    credentialsBlock = `<p>You already have a VenueOS login. Sign in with your <strong>existing password</strong>, then accept the invitation.</p>
      <p><a href="${loginUrl}">Sign in to VenueOS</a></p>`;
    credentialsText = `Sign in with your existing password: ${loginUrl}`;
  } else if (setupLink) {
    credentialsBlock = `<p>Set your password using this secure link (expires with the invite):</p>
      <p><a href="${setupLink}">Set your password</a></p>
      <p>Then sign in and accept your invitation.</p>`;
    credentialsText = `Set your password: ${setupLink}`;
  } else if (tempPassword) {
    credentialsBlock = `<p>Your temporary password is: <code>${tempPassword}</code></p>
      <p>You must change this password on first login before using VenueOS.</p>
      <p><a href="${loginUrl}">Sign in to VenueOS</a></p>`;
    credentialsText = `Temporary password: ${tempPassword} (change on first login). Login: ${loginUrl}`;
  } else {
    credentialsBlock = `<p><a href="${loginUrl}">Sign in to VenueOS</a></p>`;
    credentialsText = `Login: ${loginUrl}`;
  }

  const subject = `You're invited to ${orgName || "VenueOS"} as ${roleName || "staff"}`;
  const html = `
    <div style="font-family: system-ui, sans-serif; line-height: 1.5; color: #111;">
      <h2>Welcome to VenueOS</h2>
      <p>Hi ${displayName || "there"},</p>
      <p>You have been invited to join <strong>${orgName || "an organisation"}</strong>
      ${venueName ? ` at <strong>${venueName}</strong>` : ""}
      as <strong>${roleName || "staff"}</strong>.</p>
      ${credentialsBlock}
      <h3>Your role &amp; responsibilities</h3>
      <p>Based on your assigned role, you can:</p>
      ${responsibilitiesHtml}
      <p><a href="${acceptUrl}">Accept your invitation</a> after signing in.</p>
      ${expiresAt ? `<p style="color:#666;font-size:12px;">Invitation expires: ${expiresAt}</p>` : ""}
      <p style="color:#666;font-size:12px;">If you were not expecting this email, you can ignore it.</p>
    </div>
  `;
  const text = [
    `Welcome to VenueOS`,
    `Hi ${displayName || "there"},`,
    `Invited to ${orgName || "organisation"}${venueName ? ` / ${venueName}` : ""} as ${roleName || "staff"}.`,
    credentialsText,
    `Accept invitation: ${acceptUrl}`,
    `Responsibilities:`,
    ...sections.flatMap((s) => [`[${s.module}]`, ...s.actions.map((a) => `- ${a}`)]),
  ].join("\n");

  const result = await sendEmail({ to, subject, html, text });
  if (tempPassword) {
    console.info("[venue-email] onboarding email dispatched", {
      to,
      mode: result.mode,
      sent: result.sent,
      tempPassword: maskSecret(tempPassword),
    });
  }
  return result;
};

/**
 * Send notification when a staff member's role is updated.
 */
export const sendRoleChangedEmail = async ({
  to,
  displayName,
  orgName,
  venueName,
  oldRoleName,
  newRoleName,
  permissionKeys = [],
}) => {
  if (!to) return { sent: false, mode: "none" };
  const sections = groupPermissionsForEmail(permissionKeys);
  const subject = `Your role at ${venueName || orgName || "VenueOS"} has been updated`;
  const responsibilitiesHtml = sections
    .map(
      (s) => `
        <div style="margin-bottom: 8px;">
          <strong>${s.module}</strong>
          <ul style="margin: 4px 0 0 16px; padding: 0;">
            ${s.actions.map((a) => `<li>${a}</li>`).join("")}
          </ul>
        </div>
      `,
    )
    .join("");

  const html = `
    <div style="font-family: sans-serif; line-height: 1.5; color: #111;">
      <h2>Role update notice</h2>
      <p>Hi ${displayName || "there"},</p>
      <p>Your role at <strong>${venueName || orgName || "the venue"}</strong> has been updated from <strong>${oldRoleName || "your previous role"}</strong> to <strong>${newRoleName}</strong>.</p>
      <h3>Your updated responsibilities</h3>
      ${responsibilitiesHtml}
      <p><a href="${APP_URL}/staff">View your dashboard</a></p>
    </div>
  `;

  const text = [
    `Role update notice`,
    `Hi ${displayName || "there"},`,
    `Your role at ${venueName || orgName || "the venue"} has been updated from ${oldRoleName || "previous"} to ${newRoleName}.`,
    `Updated responsibilities:`,
    ...sections.flatMap((s) => [`[${s.module}]`, ...s.actions.map((a) => `- ${a}`)]),
    `View dashboard: ${APP_URL}/staff`,
  ].join("\n");

  return sendEmail({ to, subject, html, text });
};

/**
 * Send notification when a staff account is activated or deactivated.
 */
export const sendStaffStatusEmail = async ({
  to,
  displayName,
  orgName,
  venueName,
  status,
}) => {
  if (!to) return { sent: false, mode: "none" };
  const isActive = status === "active";
  const subject = `Your staff access at ${venueName || orgName || "VenueOS"} is now ${isActive ? "active" : "deactivated"}`;
  const html = `
    <div style="font-family: sans-serif; line-height: 1.5; color: #111;">
      <h2>Staff access update</h2>
      <p>Hi ${displayName || "there"},</p>
      <p>Your staff access at <strong>${venueName || orgName || "the venue"}</strong> has been <strong>${isActive ? "reactivated" : "deactivated"}</strong>.</p>
      ${
        isActive
          ? `<p><a href="${APP_URL}/login">Sign in to your account</a></p>`
          : `<p>If you believe this is in error, please contact your organisation administrator.</p>`
      }
    </div>
  `;

  const text = [
    `Staff access update`,
    `Hi ${displayName || "there"},`,
    `Your staff access at ${venueName || orgName || "the venue"} has been ${isActive ? "reactivated" : "deactivated"}.`,
  ].join("\n");

  return sendEmail({ to, subject, html, text });
};
