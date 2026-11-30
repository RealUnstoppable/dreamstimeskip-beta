/**
 * tests/account-bookings-notifs.test.js
 * Verification suite for:
 * 1. Account Bookings & Appointments Tab
 * 2. Notification Preferences Management
 * 3. Booking & Detailing Validation & Storage Integrity
 * 4. Password Recovery Flow
 * 5. Firestore Rules for Bookings & Quotes
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

describe('Account Bookings, Notification Preferences & Booking Integrity', () => {
    const accountHtml = fs.readFileSync(path.join(rootDir, 'account.html'), 'utf-8');
    const accountJs = fs.readFileSync(path.join(rootDir, 'js', 'account.js'), 'utf-8');
    const bookingHtml = fs.readFileSync(path.join(rootDir, 'booking.html'), 'utf-8');
    const detailingHtml = fs.readFileSync(path.join(rootDir, 'detailing.html'), 'utf-8');
    const signinHtml = fs.readFileSync(path.join(rootDir, 'sign in beta.html'), 'utf-8');
    const authJs = fs.readFileSync(path.join(rootDir, 'js', 'auth.js'), 'utf-8');
    const firestoreRules = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf-8');

    test('account.html contains Appointments tab in sidebar nav and content section', () => {
        expect(accountHtml).toContain('href="#bookings"');
        expect(accountHtml).toContain('id="bookings"');
        expect(accountHtml).toContain('id="bookings-list"');
        expect(accountHtml).toContain('id="bookings-notification"');
    });

    test('account.js exports loadUserBookings and wires tab navigation for #bookings', () => {
        expect(accountJs).toContain('export async function loadUserBookings');
        expect(accountJs).toContain("targetHash === '#bookings'");
        expect(accountJs).toContain('loadUserBookings(currentUser)');
    });

    test('account.js supports rescheduling and cancelling appointments with status tracking', () => {
        expect(accountJs).toContain('btn-reschedule');
        expect(accountJs).toContain('btn-cancel-booking');
        expect(accountJs).toContain("status: 'rescheduled'");
        expect(accountJs).toContain("status: 'cancelled'");
    });

    test('account.html contains Notification Preferences card and inputs', () => {
        expect(accountHtml).toContain('id="notification-preferences-card"');
        expect(accountHtml).toContain('id="notification-preferences-form"');
        expect(accountHtml).toContain('id="pref-email-orders"');
        expect(accountHtml).toContain('id="pref-appointments"');
        expect(accountHtml).toContain('id="pref-security-alerts"');
        expect(accountHtml).toContain('id="pref-marketing"');
        expect(accountHtml).toContain('id="save-notif-prefs-btn"');
    });

    test('account.js persists notification preferences to user document', () => {
        expect(accountJs).toContain('notificationPreferences: updatedPrefs');
        expect(accountJs).toContain('Notification preferences saved successfully!');
    });

    test('booking.html validates future dates and conflict prevention', () => {
        expect(bookingHtml).toContain('Please select a future date and time for your appointment');
        expect(bookingHtml).toContain('conflicts with an existing booking');
        expect(bookingHtml).toContain('bDateTimeInput.min =');
    });

    test('detailing.html submits to bookings collection with date validation', () => {
        expect(detailingHtml).toContain('collection(db, "bookings")');
        expect(detailingHtml).toContain('Please select a future date and time for your appointment');
        expect(detailingHtml).toContain('apptTimeInput.min =');
    });

    test('sign in beta.html and auth.js include Forgot Password recovery flow', () => {
        expect(signinHtml).toContain('id="forgot-password-link"');
        expect(authJs).toContain('sendPasswordResetEmail(auth, email)');
        expect(authJs).toContain('Password reset link sent to');
    });

    test('firestore.rules protects bookings and quotes appropriately', () => {
        expect(firestoreRules).toContain('match /bookings/{bookingId}');
        expect(firestoreRules).toContain('match /quotes/{quoteId}');
        expect(firestoreRules).toContain('resource.data.userId == request.auth.uid || isAdmin()');
    });
});
