export function initCookieConsent() {
    // If user already responded to cookies, or PrivacyConsentManager banner is active, don't show duplicate banner
    if (localStorage.getItem('cookiesAccepted') || localStorage.getItem('ru_consent') || document.getElementById('ru-consent-banner') || document.querySelector('.ru-consent-banner') || document.querySelector('[aria-label="Privacy and Cookie Preferences"]')) {
        return;
    }

    const banner = document.createElement('div');
    banner.id = 'cookie-banner';
    banner.className = 'cookie-banner';
    banner.innerHTML = `
        <div class="cookie-content">
            <p>We use cookies to improve your experience, analyze traffic, and serve personalized ads. By using our site, you agree to our <a href="terms.html">Terms and Conditions</a> and <a href="privacy.html">Privacy Policy</a>.</p>
            <div class="cookie-buttons">
                <button id="accept-cookies" class="cookie-btn primary">Accept</button>
                <button id="decline-cookies" class="cookie-btn secondary">Decline</button>
            </div>
        </div>
    `;
    
    document.body.appendChild(banner);

    document.getElementById('accept-cookies').addEventListener('click', () => {
        localStorage.setItem('cookiesAccepted', 'true');
        closeBanner(banner);
    });

    document.getElementById('decline-cookies').addEventListener('click', () => {
        localStorage.setItem('cookiesAccepted', 'false');
        try {
            window.adsbygoogle = window.adsbygoogle || [];
            window.adsbygoogle.requestNonPersonalizedAds = 1;
        } catch (_) {}
        closeBanner(banner);
    });
}

function closeBanner(banner) {
    banner.classList.add('hidden');
    setTimeout(() => {
        if (banner.parentNode) {
            banner.parentNode.removeChild(banner);
        }
    }, 300);
}
