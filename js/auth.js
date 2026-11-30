// js/auth.js
import { onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { doc, setDoc, getDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import { app, auth, db } from "./firebase.js";

import { escapeHTML, getCachedUserProfile } from './utils.js';

// Re-export instances for scripts that import from auth.js
export { app, auth, db, getCachedUserProfile };






onAuthStateChanged(auth, async (user) => {
    const authLink = document.getElementById('auth-link');
    const membershipStatusContainer = document.getElementById('membership-status-container');

    if (user) {
        // User is signed in
        let userData = await getCachedUserProfile({uid: user.uid});

        if (userData) {
            const destination = userData.isAdmin ? 'admin.html' : 'account.html';

            if (authLink) {
                authLink.href = destination;
                authLink.textContent = "My Account";
            }

            if (membershipStatusContainer) {
                membershipStatusContainer.innerHTML = `<span class="membership-status ${escapeHTML(userData.membershipLevel)}">${escapeHTML(userData.membershipLevel)}</span>`;
            }

            const currentPath = window.location.pathname;
            if (currentPath.includes('sign%20in%20beta.html') || currentPath.includes('sign in beta.html')) {
                window.location.replace(destination);
                return;
            }
        }
    } else {
        // User is signed out
        if (authLink) {
            authLink.href = 'sign in beta.html';
            authLink.textContent = "Sign In / Sign Up";
        }

        if (membershipStatusContainer) {
            membershipStatusContainer.innerHTML = '';
        }

        const currentPath = window.location.pathname;
        if (currentPath.includes('account.html') || currentPath.includes('admin.html')) {
            window.location.replace('sign in beta.html');
            return;
        }
    }
});

if (document.getElementById('auth-form')) {
    const form = document.getElementById('auth-form');
    const formTitle = document.getElementById('form-title');
    const submitBtn = document.getElementById('submit-btn');
    const toggleLink = document.getElementById('toggle-form');
    const usernameGroup = document.getElementById('username-group');
    const referralGroup = document.getElementById('referral-group');
    const phoneGroup = document.getElementById('phone-group');
    const messageEl = document.getElementById('message');

    let isSignUp = false;

    const updateFormView = () => {
        formTitle.textContent = isSignUp ? 'Sign Up' : 'Sign In';
        usernameGroup.style.display = isSignUp ? 'block' : 'none';
        if (referralGroup) referralGroup.style.display = isSignUp ? 'block' : 'none';
        if (phoneGroup) phoneGroup.style.display = isSignUp ? 'block' : 'none';
        document.getElementById('username').required = isSignUp;
        const phoneInput = document.getElementById('phone');
        if (phoneInput) phoneInput.required = isSignUp;
        submitBtn.textContent = isSignUp ? 'Sign Up' : 'Sign In';
        toggleLink.textContent = isSignUp ? "Already have an account? Sign In" : "Don't have an account? Sign Up";
        messageEl.textContent = '';
    };

    toggleLink.addEventListener('click', e => {
        e.preventDefault();
        isSignUp = !isSignUp;
        updateFormView();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('email').value.trim();
        const password = document.getElementById('password').value;
        const username = document.getElementById('username').value.trim();
        const phone = document.getElementById('phone')?.value?.trim() || '';

        messageEl.textContent = '';
        const originalBtnText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Processing...';
        submitBtn.title = 'Processing your request...';

        try {
            if (isSignUp) {
                if (!username || !email || !password || !phone) {
                    showMessage("All fields are required.");
                    return;
                }
                const userCredential = await createUserWithEmailAndPassword(auth, email, password);
                await setDoc(doc(db, "users", userCredential.user.uid), {
                    username: username || "User",
                    email: email,
                    phone: phone,
                    signupDate: serverTimestamp(),
                    isBanned: false,
                    isAdmin: false, 
                    membershipLevel: 'free',
                    checkInStreak: 0,
                    dailyCheckin: {
                        streak: 0,
                        lastClaimDate: null,
                        claimedDays: [],
                        totalClaimed: 0,
                        inventory: []
                    },
                    ordersCount: 0,
                    totalSpent: 0
                });

                // Record Universal Cross-Site Signup Origin
                try {
                    const { recordSignupOrigin } = await import('./signup-origin-tracker.js');
                    await recordSignupOrigin(db, userCredential.user);
                } catch (origErr) {
                    console.warn('Signup origin tracking deferred:', origErr);
                }

                const referralCodeVal = document.getElementById('referralCode')?.value?.trim();
                if (referralCodeVal) {
                    try {
                        const { getFunctions, httpsCallable } = await import("https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js");
                        const functions = getFunctions(app);
                        const processReferral = httpsCallable(functions, 'processReferral');
                        await processReferral({ referrerUid: referralCodeVal });
                    } catch (refErr) {
                         console.error('Manager info: Error calling processReferral:', refErr);
                    }
                }

                sessionStorage.setItem('newUser', 'true');
                const redirectParam = urlParams.get('redirect');
                const allowedRedirects = ['medixly.html', 'index.html', 'store.html', 'shop.html', 'memberships.html', 'checkout.html', 'checkout-premium.html', 'checkout-ultimate.html'];
                const cleanParam = redirectParam ? redirectParam.replace(/^\/+/, '') : '';
                const destination = (cleanParam && allowedRedirects.includes(cleanParam)) ? cleanParam : 'account.html';
                window.location.replace(destination);
            } else {
                const userCredential = await signInWithEmailAndPassword(auth, email, password);
                const userDoc = await getDoc(doc(db, "users", userCredential.user.uid));

                if (userDoc.exists() && !userDoc.data().isBanned) {
                    const redirectParam = urlParams.get('redirect');
                    const allowedRedirects = ['medixly.html', 'index.html', 'store.html', 'shop.html', 'memberships.html', 'checkout.html', 'checkout-premium.html', 'checkout-ultimate.html'];
                    const cleanParam = redirectParam ? redirectParam.replace(/^\/+/, '') : '';
                    let destination = userDoc.data().isAdmin ? 'admin.html' : 'account.html';
                    if (cleanParam && !userDoc.data().isAdmin && allowedRedirects.includes(cleanParam)) {
                        destination = cleanParam;
                    }
                    window.location.replace(destination);
                } else {
                    await signOut(auth);
                    showMessage("This account is suspended or does not exist.");
                }
            }
        } catch (error) {
            console.error(`Manager info: ${isSignUp ? 'Signup' : 'Signin'} Error:`, error.message);
            showMessage(getFirebaseErrorMessage(error));
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = originalBtnText;
            submitBtn.removeAttribute('title');
        }
    });

    function showMessage(msg) { messageEl.textContent = msg; }
    updateFormView();

    // Password Reset Flow
    const forgotPwLink = document.getElementById('forgot-password-link');
    if (forgotPwLink) {
        forgotPwLink.addEventListener('click', async (e) => {
            e.preventDefault();
            const email = document.getElementById('email')?.value?.trim();
            if (!email) {
                messageEl.style.color = '#ef4444';
                showMessage("Please enter your email in the field above first.");
                return;
            }
            try {
                await sendPasswordResetEmail(auth, email);
                messageEl.style.color = '#10b981';
                showMessage(`Password reset link sent to ${email}. Check your inbox!`);
            } catch (err) {
                console.error("Password reset error:", err);
                messageEl.style.color = '#ef4444';
                showMessage(getFirebaseErrorMessage(err));
            }
        });
    }

    // Auto-fill referral code if present in URL
    const urlParams = new URLSearchParams(window.location.search);
    const refCode = urlParams.get('ref');
    if (refCode) {
        isSignUp = true;
        updateFormView();
        const refInput = document.getElementById('referralCode');
        if (refInput) {
            refInput.value = refCode;
        }
    }
}

export function getFirebaseErrorMessage(error) {
    switch (error.code) {
        case 'auth/invalid-email':
            return 'Please enter a valid email address.';
        case 'auth/user-not-found':
        case 'auth/wrong-password':
        case 'auth/invalid-credential':
            return 'Invalid email or password.';
        case 'auth/email-already-in-use':
            return 'An account with this email already exists.';
        case 'auth/weak-password':
            return 'Password should be at least 6 characters.';
        default:
            return 'An unexpected error occurred. Please try again.';
    }
}

