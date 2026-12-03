import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

describe('Dreams TimeSkip Launch Portal Integrity', () => {
    const filePath = path.join(ROOT_DIR, 'dts.html');
    const html = fs.readFileSync(filePath, 'utf8');

    it('verifies dts.html has canonical URL https://realunstoppable.store/dts and dreamstimeskip.html redirect', () => {
        expect(html).toContain('<link rel="canonical" href="https://realunstoppable.store/dts">');
        expect(html).toContain('<meta property="og:url" content="https://realunstoppable.store/dts">');

        const legacyRedirectPath = path.join(ROOT_DIR, 'dreamstimeskip.html');
        expect(fs.existsSync(legacyRedirectPath)).toBe(true);
        const redirectHtml = fs.readFileSync(legacyRedirectPath, 'utf8');
        expect(redirectHtml).toContain('url=/dts');
    });

    it('verifies dreamstimeskip.html and dts.html SEO metadata and JSON-LD schema markup', () => {
        const legacyRedirectPath = path.join(ROOT_DIR, 'dreamstimeskip.html');
        const redirectHtml = fs.readFileSync(legacyRedirectPath, 'utf8');

        // dreamstimeskip.html SEO head & h1 optimizations
        expect(redirectHtml).toContain('Dreams TimeSkip (DreamsTimeskip)');
        expect(redirectHtml).toContain('<meta name="robots" content="index, follow">');
        expect(redirectHtml).toContain('<link rel="canonical" href="https://realunstoppable.store/dreamstimeskip.html">');
        expect(redirectHtml).toContain('"@type": "WebPage"');
        expect(redirectHtml).toContain('"alternateName": "DreamsTimeskip"');
        expect(redirectHtml).toContain('<h1>Dreams TimeSkip — Season OG</h1>');

        // dts.html SEO head & structured data optimizations
        expect(html).toContain('Dreams TimeSkip (DreamsTimeskip)');
        expect(html).toContain('<meta name="robots" content="index, follow">');
        expect(html).toContain('"@type": "WebPage"');
        expect(html).toContain('"name": "Dreams TimeSkip"');
        expect(html).toContain('"alternateName": "DreamsTimeskip"');

        // index.html homepage link and title checks
        const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
        expect(indexHtml).toContain('Dreams TimeSkip Official Page');
        expect(indexHtml).not.toContain('<title>DreamsTimeskip Hub');
    });

    it('contains the Phase Two Road to 2027 DTS launch section (#dts)', () => {
        expect(html).toContain('id="dts"');
        expect(html).toContain('class="video-hero-container"');
        expect(html).toContain('DREAMS TIMESKIP LAUNCH');
    });

    it('renders all three buttons in the DTS launch section with correct links and triggers', () => {
        // DTS Launch Section buttons
        expect(html).toContain('id="dts-join-waitlist-btn"');
        expect(html).toContain('Claim Founder Whitelist');
        expect(html).toContain('id="dts-join-discord-btn"');
        expect(html).toContain('mc-btn-discord');
        expect(html).toContain('https://discord.gg/aYuEdG9Gh7');
        expect(html).toContain('id="dts-whats-new-btn"');
        expect(html).toContain('new-dts.html');
        expect(html).toContain("What's New in DTS");
    });

    it('contains valid CSS definitions for Discord 3D button and pointer-events layering', () => {
        expect(html).toContain('.mc-btn-discord');
        expect(html).toContain('#5865F2');
        expect(html).toContain('pointer-events: none');
        expect(html).toContain('.hero-buttons .mc-btn');
    });

    it('renders the Live Minecraft Login Streak callout and button in the featured realm card', () => {
        expect(html).toContain('Everything New &amp; Live Login Streaks');
        expect(html).toContain('dts.realunstoppable.store');
        expect(html).toContain('class="og-streak-callout"');
        expect(html).toContain('MINECRAFT LOGIN STREAK');
        expect(html).toContain('LIVE • DTS.REALUNSTOPPABLE.STORE');
        expect(html).toContain('id="og-unlock-streak-btn"');
        expect(html).toContain('Open Live Minecraft Login Streak');
    });

    it('positions the Live Streak CTA button strictly above the Learn More button in Card 1', () => {
        const cardStart = html.indexOf('id="og-featured-card"');
        expect(cardStart).toBeGreaterThan(-1);

        const streakBtnPos = html.indexOf('id="og-unlock-streak-btn"', cardStart);
        const learnMoreBtnPos = html.indexOf('Learn More', streakBtnPos);

        expect(streakBtnPos).toBeGreaterThan(cardStart);
        expect(learnMoreBtnPos).toBeGreaterThan(streakBtnPos);
    });

    it('includes the Live Minecraft Login Streak dialog modal with account sync, server stats, and rewards roadmap', () => {
        expect(html).toContain('id="og-streak-modal"');
        expect(html).toContain('MINECRAFT LOGIN DAILY STREAK');
        expect(html).toContain('LIVE SERVER STREAK SYNC ACTIVE');
        
        // Form views
        expect(html).toContain('id="og-streak-auth-view"');
        expect(html).toContain('id="og-streak-link-view"');
        expect(html).toContain('id="og-streak-dashboard-view"');

        // Live server streak telemetry widgets
        expect(html).toContain('id="og-dash-server-streak-val"');
        expect(html).toContain('id="og-dash-server-last-login"');
        expect(html).toContain('id="og-dash-server-logins"');

        // Minecraft IGN inputs and heads
        expect(html).toContain('id="og-reg-mc-ign"');
        expect(html).toContain('id="og-reg-head"');
        expect(html).toContain('id="og-login-mc-ign"');
        expect(html).toContain('id="og-login-head"');
        expect(html).toContain('id="og-link-mc-ign"');
        expect(html).toContain('id="og-link-head"');

        // Claim button and roadmap
        expect(html).toContain('id="og-dash-claim-btn"');
        expect(html).toContain('id="og-streak-rewards-list"');
    });

    it('contains CSS styling for .mc-btn-streak and .og-streak-callout', () => {
        expect(html).toContain('.og-streak-callout');
        expect(html).toContain('.mc-btn-streak');
        expect(html).toContain('.mc-btn-streak.claimed');
        expect(html).toContain('.og-reward-card-mini');
    });

    it('styles .info-card-wide to extend across free space in the grid', () => {
        expect(html).toContain('.info-card.info-card-wide');
        expect(html).toContain('grid-column: 1 / -1');
        expect(html).toContain('grid-template-columns: 440px 1fr');
    });

    it('renders the LINK MINECRAFT IGN & START STREAK cta and unlinked status badge', () => {
        expect(html).toContain('⚔️ LINK MINECRAFT IGN &amp; START STREAK');
        expect(html).toContain('Link your Minecraft IGN to track your live server login streak!');
    });

    describe('Streak button & status conditional behavior based on account settings', () => {
        let dom;
        let getEffectiveLinkedUser;
        let updatePreLaunchStreakUI;

        beforeEach(() => {
            // Setup DOM environment matching dreamstimeskip.html
            document.body.innerHTML = `
                <div class="og-streak-callout" id="og-streak-callout-box">
                    <div id="og-streak-card-status" class="og-streak-status-badge">Link your Minecraft IGN to track your live server login streak!</div>
                </div>
                <button id="og-unlock-streak-btn" class="mc-btn mc-btn-streak" type="button">⚔️ LINK MINECRAFT IGN &amp; START STREAK</button>
            `;

            // Extract the function implementation from dreamstimeskip.html
            const funcMatch = html.match(/function getEffectiveLinkedUser[\s\S]*?return \{[\s\S]*?\};?\s*\}/);
            const updateMatch = html.match(/function updatePreLaunchStreakUI[\s\S]*?\n        \}/);
            
            expect(funcMatch).not.toBeNull();
            expect(updateMatch).not.toBeNull();

            // Evaluate functions in test scope
            const evalFn = new Function(funcMatch[0] + '\n' + updateMatch[0] + '\nreturn { getEffectiveLinkedUser, updatePreLaunchStreakUI };');
            const funcs = evalFn();
            getEffectiveLinkedUser = funcs.getEffectiveLinkedUser;
            updatePreLaunchStreakUI = funcs.updatePreLaunchStreakUI;
        });

        test('unlinked user / signed out: shows link callout and LINK MINECRAFT IGN & START STREAK button', () => {
            updatePreLaunchStreakUI(null, null);

            const btn = document.getElementById('og-unlock-streak-btn');
            const cardStatus = document.getElementById('og-streak-card-status');

            expect(btn.innerHTML).toContain('LINK MINECRAFT IGN');
            expect(cardStatus.style.display).not.toBe('none');
            expect(cardStatus.textContent).toContain('Link your Minecraft IGN');
        });

        test('user with username in settings: shows View Streak and hides link account section', () => {
            const mockUser = { uid: 'user_123', email: 'test@example.com' };
            const mockProfile = { username: 'Dreamer_01' };

            updatePreLaunchStreakUI(mockUser, mockProfile);

            const btn = document.getElementById('og-unlock-streak-btn');
            const cardStatus = document.getElementById('og-streak-card-status');

            expect(btn.innerHTML).toContain('View Streak');
            expect(cardStatus.style.display).toBe('none');
        });

        test('user with minecraft username in settings (socials.minecraft or minecraft): shows View Streak and hides link section', () => {
            const mockUser = { uid: 'user_456' };
            const mockProfile = { socials: { minecraft: 'Notch_OG' } };

            updatePreLaunchStreakUI(mockUser, mockProfile);

            const btn = document.getElementById('og-unlock-streak-btn');
            const cardStatus = document.getElementById('og-streak-card-status');

            expect(btn.innerHTML).toContain('View Streak');
            expect(cardStatus.style.display).toBe('none');
        });

        test('user with empty settings profile: remains unlinked with link account prompt', () => {
            const mockUser = { uid: 'user_789' };
            const mockProfile = { username: '', minecraft: '' };

            updatePreLaunchStreakUI(mockUser, mockProfile);

            const btn = document.getElementById('og-unlock-streak-btn');
            const cardStatus = document.getElementById('og-streak-card-status');

            expect(btn.innerHTML).toContain('LINK MINECRAFT IGN');
            expect(cardStatus.style.display).not.toBe('none');
        });
    });

    describe('Sitewide Minecraft Username Uniqueness & Account Linking Protection', () => {
        it('imports checkMinecraftAvailability, claimMinecraftLink, and MC_ALREADY_LINKED_MESSAGE from minecraft-link-service.js', () => {
            expect(html).toContain("from './js/minecraft-link-service.js'");
            expect(html).toContain('checkMinecraftAvailability');
            expect(html).toContain('claimMinecraftLink');
        });

        it('verifies username availability before creating account in waitlist registration form (#wl-register-form)', () => {
            expect(html).toContain('checkMinecraftAvailability(mcUsername, null');
            expect(html).toContain('claimMinecraftLink(db, user.uid, mcUsername');
        });

        it('verifies username availability before linking in waitlist login form (#wl-login-form)', () => {
            expect(html).toContain('checkMinecraftAvailability(mcUsername, user.uid');
            expect(html).toContain('claimMinecraftLink(db, user.uid, mcUsername');
        });

        it('verifies username availability in authenticated waitlist form (#wl-authed-form)', () => {
            expect(html).toContain('checkMinecraftAvailability(mcUsername, currentUser.uid');
        });

        it('verifies username availability before creating account in streak registration form (#og-streak-register-form)', () => {
            expect(html).toContain('checkMinecraftAvailability(mcUsername, null');
            expect(html).toContain('claimMinecraftLink(db, user.uid, mcUsername');
        });

        it('verifies username availability in streak login and link forms', () => {
            expect(html).toContain('checkMinecraftAvailability(mcUsername, user.uid');
            expect(html).toContain('checkMinecraftAvailability(mcUsername, currentUser.uid');
        });

        it('displays the exact required collision message when taken', () => {
            expect(html).toContain('This Minecraft username is already linked to a different account. If you think this is a mistake, contact us.');
        });
    });

    describe('Dreams OG Launch & End Portal Countdown Configuration', () => {
        it('configures the End Portal opening countdown for 1:30 PM EST on Sunday, November 22, 2026', () => {
            expect(html).toContain('new Countdown("2026-11-22T13:30:00-05:00", "countdown-1")');
        });

        it('sets the Founder whitelist cutoff to 11:59 PM EDT launch on October 20, 2026', () => {
            expect(html).toContain("const cutoff = new Date('2026-10-20T23:59:00-04:00');");
        });
    });

    describe('Dreams OG Maintenance, End Portal Header & Server Status Verification', () => {
        it('confirms End Portal opens header, purple countdown, and Dreams OG maintenance badges', () => {
            expect(html).toContain('DREAMS OG IN MAINTENANCE');
            expect(html).toMatch(/<h1[^>]*>End Portal opens 1:30 PM sunday (<span[^>]*>)?22(<\/span>)? 2026<\/h1>/i);
            expect(html).toContain('countdown-purple');
            expect(html).toContain('/images/end-portal.jpg');
        });

        it('renders the 3 gallery archive buttons on the Dreams page', () => {
            expect(html).toContain('id="hub-gallery-dreams"');
            expect(html).toContain('mc-btn-red');
            expect(html).toContain('id="hub-gallery-dreams-og"');
            expect(html).toContain('mc-btn-green');
            expect(html).toContain('id="hub-gallery-dreams-timeskip"');
            expect(html).toContain('mc-btn-disabled');
        });

        it('renders the Dreams OG maintenance box with server is still up notice and join below options', () => {
            expect(html).toContain('class="mc-maintenance-box"');
            expect(html).toContain('DREAMS OG IN MAINTENANCE');
            expect(html).toContain('SERVER IS STILL UP');
            expect(html).toContain('Dreams OG is in maintenance — the server is still up!');
            expect(html).toContain('Server is Still Up');
            expect(html).toContain('In Maintenance');
        });

        it('features the progress bar graphic showing Dreams OG maintenance in progress', () => {
            expect(html).toContain('class="mc-progress-bar-indeterminate"');
            expect(html).toContain('class="mc-progress-track"');
            expect(html).toContain('Under Maintenance');
        });

        it('contains accessible markup for the maintenance box and progress graphic', () => {
            expect(html).toContain('role="region" aria-label="Dreams OG Maintenance - Server Online"');
            expect(html).toContain('role="progressbar" aria-label="Dreams OG maintenance active"');
        });
    });

    describe('Join Server Button & Crossplay Connection Modal Verification', () => {
        it('renders the Join Server button in the hero buttons container', () => {
            expect(html).toContain('id="join-server-btn"');
            expect(html).toContain('Join Server');
            expect(html).toContain('open-join-server-trigger');
        });

        it('includes the Join Server dialog modal with accessible attributes and Minecraft styling', () => {
            expect(html).toContain('id="join-server-modal"');
            expect(html).toContain('class="mc-modal mc-join-server-modal"');
            expect(html).toContain('JOIN DREAMS SERVER');
            expect(html).toContain('id="close-join-server-btn"');
        });

        it('displays all three connection fields: Java IP, Bedrock Address, and Bedrock Port', () => {
            expect(html).toContain('id="display-java-ip"');
            expect(html).toContain('id="display-bedrock-ip"');
            expect(html).toContain('id="display-bedrock-port"');
            expect(html).toContain('19132');
            expect(html).toContain('dts.realunstoppable.store');
        });

        it('clarifies that Java does not require a port and Bedrock port is 19132', () => {
            expect(html).toContain('NO PORT REQUIRED');
            expect(html).toContain('Bedrock Port is <strong>19132</strong> (Java Edition does not have a port)');
        });

        it('provides individual copy buttons for all 3 fields', () => {
            expect(html).toContain('id="copy-java-ip-btn"');
            expect(html).toContain('Copy Java IP');
            expect(html).toContain('id="copy-bedrock-ip-btn"');
            expect(html).toContain('Copy Address');
            expect(html).toContain('id="copy-bedrock-port-btn"');
            expect(html).toContain('Copy Port');
        });

        it('includes Open Minecraft launcher buttons for both mobile and Java launcher', () => {
            expect(html).toContain('id="open-mc-mobile-btn"');
            expect(html).toContain('minecraft://?addExternalServer=Dreams%20TimeSkip|dts.realunstoppable.store:19132');
            expect(html).toContain('Open Bedrock (Mobile)');
            expect(html).toContain('id="open-mc-java-btn"');
            expect(html).toContain('Open Java Launcher');
        });

        it('contains CSS definitions for Join Server modal and launcher buttons', () => {
            expect(html).toContain('.mc-join-server-modal');
            expect(html).toContain('.join-fields-container');
            expect(html).toContain('.join-field-card');
            expect(html).toContain('.join-copy-btn');
            expect(html).toContain('.join-launch-btn');
        });
    });

    describe("What's New in DTS (new-dts.html) Join Server Modal Verification", () => {
        const newDtsPath = path.join(ROOT_DIR, 'new-dts.html');
        const newDtsHtml = fs.readFileSync(newDtsPath, 'utf8');

        it('renders the Join Server button on new-dts.html', () => {
            expect(newDtsHtml).toContain('id="join-server-btn"');
            expect(newDtsHtml).toContain('Join Server');
        });

        it('includes the Join Server modal and copy buttons in new-dts.html', () => {
            expect(newDtsHtml).toContain('id="join-server-modal"');
            expect(newDtsHtml).toContain('id="copy-java-ip-btn"');
            expect(newDtsHtml).toContain('id="copy-bedrock-ip-btn"');
            expect(newDtsHtml).toContain('id="copy-bedrock-port-btn"');
            expect(newDtsHtml).toContain('19132');
            expect(newDtsHtml).toContain('id="open-mc-mobile-btn"');
            expect(newDtsHtml).toContain('id="open-mc-java-btn"');
        });
    });

    describe('Pre-Launch Streak Celebration Animation & Web Audio Integration', () => {
        it('links the shared streakCelebration.css stylesheet', () => {
            expect(html).toContain('href="/css/streakCelebration.css"');
        });

        it('contains the Duolingo x Minecraft celebration modal (#mc-flare-modal) with canvas, odometer, and flame container', () => {
            expect(html).toContain('id="mc-flare-modal"');
            expect(html).toContain('id="mc-celebration-canvas"');
            expect(html).toContain('id="mc-flare-heat-bloom"');
            expect(html).toContain('id="mc-shockwave-ring"');
            expect(html).toContain('id="flare-voxel-flame-container"');
            expect(html).toContain('id="flare-streak-odometer-container"');
            expect(html).toContain('id="flare-streak-roll-prev"');
            expect(html).toContain('id="flare-streak-roll-next"');
            expect(html).toContain('id="flare-weekly-hotbar-container"');
            expect(html).toContain('id="flare-rarity-pill"');
            expect(html).toContain('id="flare-icon-container"');
            expect(html).toContain('id="flare-item-name"');
            expect(html).toContain('id="flare-points-bonus"');
            expect(html).toContain('id="flare-item-desc"');
            expect(html).toContain('id="flare-celebration-banner"');
            expect(html).toContain('id="flare-collect-btn"');
        });

        it('imports triggerFlareAnimation and streakAudio in script module', () => {
            expect(html).toContain("import { triggerFlareAnimation, streakCelebration } from './js/streakCelebration.js';");
            expect(html).toContain("import { streakAudio } from './js/streakSoundEngine.js';");
        });

        it('triggers celebration animation and audio context upon successful streak claim', () => {
            expect(html).toContain('triggerFlareAnimation(claimRes.streak, claimRes.rewardItem');
            expect(html).toContain('streakAudio.ensureContext()');
        });
    });

    describe('Dreams Christmas 2026 Event Banner & Countdown Verification', () => {
        it('renders the Dreams Christmas banner strictly below the End section and above realm gallery', () => {
            expect(html).toContain('id="dreams-christmas-banner"');
            expect(html).toContain('class="dts-christmas-banner"');

            const endSectionIndex = html.indexOf('class="video-hero-container"');
            const christmasBannerIndex = html.indexOf('id="dreams-christmas-banner"');
            const gallerySectionIndex = html.indexOf('id="realm-gallery"');

            expect(endSectionIndex).toBeGreaterThan(-1);
            expect(christmasBannerIndex).toBeGreaterThan(endSectionIndex);
            expect(gallerySectionIndex).toBeGreaterThan(christmasBannerIndex);
        });

        it('displays heading saying Dreams Christmas starts 12.01.2026 and promises loads of rewards', () => {
            expect(html).toMatch(/Dreams Christmas starts 12\.01\.2026/i);
            expect(html).toMatch(/players will get loads of rewards/i);
            expect(html).toContain('Loads of Rewards');
        });

        it('contains the Christmas themed countdown container and initializes countdown for 12.01.2026', () => {
            expect(html).toContain('id="countdown-christmas"');
            expect(html).toContain('countdown-christmas');
            expect(html).toContain('new Countdown("2026-12-01T00:00:00-05:00", "countdown-christmas");');
            expect(html).toContain('countdown-ended-christmas');
        });

        it('contains Christmas themed CSS definitions (snow overlay, festive colors, rewards grid)', () => {
            expect(html).toContain('.dts-christmas-banner');
            expect(html).toContain('.christmas-snow-overlay');
            expect(html).toContain('.countdown-christmas');
            expect(html).toContain('.christmas-rewards-grid');
            expect(html).toContain('.christmas-reward-card');
        });
    });
});

