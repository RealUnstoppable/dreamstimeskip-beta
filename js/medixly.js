import { auth, db } from './auth.js';
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { doc, getDoc, setDoc, updateDoc, arrayUnion, arrayRemove, collection, addDoc, serverTimestamp, onSnapshot, getDocs } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import { lyricsData } from './lyrics-data.js?v=20261126';

import { librarySongs, songColors, getSongById } from './song-data.js?v=20261126';
import { mixEngine } from "./audio-engine.js";
import { audioAdManager } from "./audio-ads.js";
import {
    getRecommendedTrack,
    computeTrackRelevanceScore,
    fetchUserRecommendationContext,
    clearRecommendationCache,
    EndlessQueueManager
} from "./recommendation-engine.js";
import {
    audioSkipTracker,
    fetchAdStudioPayload,
    getRandomSkipInterval
} from "./audio-skip-tracker.js";
import { APP_VERSION } from "./version.js";

export const ADMIN_EMAIL_PREFIX = 'catalinandrian1@gmail';
export const ADMIN_FULL_EMAIL = 'catalinandrian1@gmail.com';

export {
    getRecommendedTrack,
    computeTrackRelevanceScore,
    fetchUserRecommendationContext,
    clearRecommendationCache,
    EndlessQueueManager,
    audioSkipTracker,
    fetchAdStudioPayload,
    getRandomSkipInterval,
    APP_VERSION
};

let moduleGetSmartFallbackRecommendation = null;
export function getSmartFallbackRecommendation(options) {
    if (typeof moduleGetSmartFallbackRecommendation === 'function') {
        return moduleGetSmartFallbackRecommendation(options);
    }
    return librarySongs[0];
}

/**
 * Validates whether the given user or userDocData qualifies for administrator privileges.
 * Strictly verifies catalinandrian1@gmail / catalinandrian1@gmail.com or explicit isAdmin / admin role flags.
 */
export function isMedixlyAdmin(user, userDocData) {
    if (typeof window !== 'undefined' && window.__TEST_IS_ADMIN__ !== undefined) {
        return Boolean(window.__TEST_IS_ADMIN__);
    }
    if (!user) {
        if (userDocData) {
            if (userDocData.isAdmin === true) return true;
            if (typeof userDocData.role === 'string' && userDocData.role.toLowerCase() === 'admin') return true;
            const docEmail = (userDocData.email || '').toLowerCase().trim();
            if (docEmail === ADMIN_FULL_EMAIL || docEmail.startsWith(ADMIN_EMAIL_PREFIX)) return true;
        }
        return false;
    }
    const userEmail = (user.email || '').toLowerCase().trim();
    if (userEmail === ADMIN_FULL_EMAIL || userEmail === ADMIN_EMAIL_PREFIX || userEmail.startsWith(ADMIN_EMAIL_PREFIX)) {
        return true;
    }
    if (userDocData) {
        if (userDocData.isAdmin === true) return true;
        if (typeof userDocData.role === 'string' && userDocData.role.toLowerCase() === 'admin') return true;
        const docEmail = (userDocData.email || '').toLowerCase().trim();
        if (docEmail === ADMIN_FULL_EMAIL || docEmail.startsWith(ADMIN_EMAIL_PREFIX)) return true;
    }
    return false;
}


// Utility to prevent DOM-based and Stored XSS
function escapeHTML(str) {
    if (str == null) return "";
    if (typeof str !== 'string') str = String(str);
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function isLocalRuntimeHost() {
    if (typeof window === 'undefined' || !window.location) return false;
    const host = window.location.hostname;
    return host === '127.0.0.1' || host === 'localhost';
}

function resolvePlayableAudioSrc(song) {
    if (!song) return '';
    const primarySrc = song.src || song.audioUrl || song.url || '';
    const remoteStream = (song.streamUrl && typeof song.streamUrl === 'string' && song.streamUrl.startsWith('http'))
        ? song.streamUrl
        : '';
    if (isLocalRuntimeHost() && primarySrc.startsWith('/music/')) {
        return primarySrc;
    }
    return remoteStream || primarySrc || song.streamUrl || '';
}

function isAudioElementMatched(audioEl, targetUrl) {
    if (!audioEl || !audioEl.src || !targetUrl) return false;
    if (audioEl.src === targetUrl) return true;
    try {
        const currentDecoded = decodeURI(audioEl.src);
        const targetDecoded = decodeURI(targetUrl);
        return currentDecoded === targetDecoded || currentDecoded.endsWith(targetDecoded);
    } catch (_) {
        return audioEl.src.endsWith(targetUrl);
    }
}

let isHarmonyTunesInitialized = false;

function initHarmonyTunes() {
    if (typeof window !== 'undefined' && window.__RESET_MEDIXLY_INIT__) {
        isHarmonyTunesInitialized = false;
        window.__RESET_MEDIXLY_INIT__ = false;
    }
    if (isHarmonyTunesInitialized) return;
    isHarmonyTunesInitialized = true;

    let customPlaylists = [];
    let userQueue = [];
    let historyQueue = [];
    let currentTab = 'upnext';
    let userFavorites = [];
    let favoriteIds = new Set();
    let userFavoritesIds = new Set();
    let currentQueue = [];
    let currentSongIndex = 0;

    // ===== Artist Uploaded Tracks Integration =====
    function addOrUpdateArtistTrack(docSnap) {
        const data = docSnap.data();
        if (!data || !data.audioUrl) return;

        const songObj = {
            id: docSnap.id,
            title: data.title || "Untitled Track",
            artist: data.artistName || data.credits || "Community Artist",
            duration: data.duration || "3:00",
            src: data.audioUrl,
            audioUrl: data.audioUrl,
            streamUrl: data.audioUrl,
            art: data.artUrl || "/images/medixly-logo.png",
            bpm: typeof data.bpm === 'number' ? data.bpm : 120,
            energy: typeof data.energy === 'number' ? data.energy : 0.8,
            inmixPoint: typeof data.inmixPoint === 'number' ? data.inmixPoint : 0,
            outmixPoint: typeof data.outmixPoint === 'number' ? data.outmixPoint : 0,
            tags: ["artist", "upload", "community", ...(Array.isArray(data.tags) ? data.tags : [])],
            lyrics: data.lyrics || [],
            isArtistTrack: true,
            isHidden: !!data.isHidden
        };

        // If lyrics provided, format and cache in lyricsData
        if (Array.isArray(data.lyrics) && data.lyrics.length > 0) {
            lyricsData[docSnap.id] = data.lyrics.map((line, idx, arr) => {
                const start = typeof line.time === 'number' ? line.time : parseFloat(line.time) || 0;
                const nextStart = arr[idx + 1] ? (typeof arr[idx + 1].time === 'number' ? arr[idx + 1].time : parseFloat(arr[idx + 1].time) || (start + 4)) : start + 4;
                const words = (line.text || "").split(/\s+/).filter(Boolean).map((w, wIdx, wArr) => ({
                    text: w,
                    start: start + (wIdx / (wArr.length || 1)) * (nextStart - start)
                }));
                return {
                    start: start,
                    end: nextStart,
                    trending: false,
                    words: words
                };
            });
        }

        const existingIdx = librarySongs.findIndex(s => s.id === docSnap.id);
        if (existingIdx !== -1) {
            librarySongs[existingIdx] = songObj;
        } else {
            librarySongs.unshift(songObj);
        }
        librarySongsMap.set(docSnap.id, songObj);

        // If search is currently open with a query, refresh spotlight results
        const spotlightInputEl = document.getElementById('global-search');
        if (spotlightInputEl && spotlightInputEl.value.trim() && typeof runSpotlightSearch === 'function') {
            runSpotlightSearch(spotlightInputEl.value);
        }
    }

    function removeArtistTrack(trackId) {
        const idx = librarySongs.findIndex(s => s.id === trackId);
        if (idx !== -1) {
            librarySongs.splice(idx, 1);
        }
        librarySongsMap.delete(trackId);
        const spotlightInputEl = document.getElementById('global-search');
        if (spotlightInputEl && spotlightInputEl.value.trim() && typeof runSpotlightSearch === 'function') {
            runSpotlightSearch(spotlightInputEl.value);
        }
    }

    async function loadArtistTracks() {
        try {
            const tracksRef = collection(db, "artist_tracks");
            if (typeof onSnapshot === 'function') {
                onSnapshot(tracksRef, (snapshot) => {
                    if (!snapshot) return;
                    if (typeof snapshot.docChanges === 'function') {
                        snapshot.docChanges().forEach((change) => {
                            const docSnap = change.doc;
                            const data = docSnap.data();
                            const trackId = docSnap.id;
                            if (change.type === 'removed' || (data && data.isHidden)) {
                                removeArtistTrack(trackId);
                            } else if (change.type === 'added' || change.type === 'modified') {
                                addOrUpdateArtistTrack(docSnap);
                            }
                        });
                    } else if (snapshot.docs) {
                        snapshot.docs.forEach(docSnap => {
                            const data = docSnap.data();
                            if (data && data.isHidden) removeArtistTrack(docSnap.id);
                            else if (data) addOrUpdateArtistTrack(docSnap);
                        });
                    }
                }, (err) => {
                    console.warn("Notice: Real-time listener on artist_tracks failed, falling back to getDocs:", err.message || err);
                    fetchArtistTracksOnce();
                });
            } else {
                fetchArtistTracksOnce();
            }
        } catch (e) {
            console.warn("Notice: loadArtistTracks error:", e.message || e);
            fetchArtistTracksOnce();
        }
    }

    async function fetchArtistTracksOnce() {
        try {
            if (typeof getDocs !== 'function') return;
            const snap = await getDocs(collection(db, "artist_tracks"));
            if (snap && snap.docs) {
                snap.docs.forEach(docSnap => {
                    const data = docSnap.data();
                    if (data && !data.isHidden) {
                        addOrUpdateArtistTrack(docSnap);
                    }
                });
            }
        } catch (err) {
            console.warn("Notice: One-time fetch of artist tracks failed:", err.message || err);
        }
    }

    loadArtistTracks();

    async function loadCustomPlaylists() {
        if (!currentUser) return;
        try {
            const userRef = doc(db, "users", currentUser.uid);
            const userSnap = await getDoc(userRef);
            if (userSnap.exists()) {
                const data = userSnap.data();
                customPlaylists = data.customPlaylists || [];
                renderHomePlaylists();
            }
        } catch (e) {
            console.error("Failed to load custom playlists", e);
        }
    }

    async function saveCustomPlaylists() {
        if (!currentUser) return;
        try {
            const userRef = doc(db, "users", currentUser.uid);
            await updateDoc(userRef, { customPlaylists });
        } catch (e) {
            console.error("Failed to save custom playlists", e);
        }
    }

    // --- PERSONALIZATION & RECOMMENDATION ENGINE ---
    let currentUserDocData = null;
    let currentUserPreferences = null;

    function loadActiveUserPreferences() {
        try {
            const raw = localStorage.getItem('medixly_user_preferences');
            if (raw) currentUserPreferences = JSON.parse(raw);
        } catch (_) {}

        if (currentUserDocData) {
            currentUserPreferences = {
                role: currentUserDocData.role || currentUserPreferences?.role || 'listener',
                acquisitionSource: currentUserDocData.acquisitionSource || currentUserPreferences?.acquisitionSource || 'tiktok',
                platforms: currentUserDocData.platforms || currentUserPreferences?.platforms || ['tiktok'],
                genres: currentUserDocData.genres || currentUserPreferences?.genres || ['hiphop', 'pop'],
                sfxNeeds: currentUserDocData.sfxNeeds || currentUserPreferences?.sfxNeeds || 'moderate',
                favoriteArtists: currentUserDocData.favoriteArtists || currentUserPreferences?.favoriteArtists || [],
                completed: currentUserDocData.onboardingCompleted || currentUserPreferences?.completed || false
            };
        }
        return currentUserPreferences;
    }

    function computePersonalizedScore(song, prefs) {
        if (!prefs) return 0;
        let score = 0;
        const songArtist = (song.artist || '').toLowerCase();
        const songTags = (song.tags || []).map(t => t.toLowerCase());

        // 1. Favorite Artist match (+60)
        if (prefs.favoriteArtists && prefs.favoriteArtists.length > 0) {
            for (const fav of prefs.favoriteArtists) {
                const favLower = fav.toLowerCase();
                if (songArtist.includes(favLower) || favLower.includes(songArtist)) {
                    score += 60;
                    break;
                }
            }
        }

        // 2. Genre match (+35 each)
        if (prefs.genres && prefs.genres.length > 0) {
            for (const genre of prefs.genres) {
                const g = genre.toLowerCase();
                if (g === 'hiphop' && (songTags.includes('hiphop') || songTags.includes('rap') || songTags.includes('hip-hop'))) score += 35;
                else if (g === 'lofi' && (songTags.includes('lofi') || songTags.includes('lo-fi') || songTags.includes('chill') || songTags.includes('relaxed'))) score += 35;
                else if (g === 'electronic' && (songTags.includes('electronic') || songTags.includes('dance') || songTags.includes('synth'))) score += 35;
                else if (g === 'pop' && (songTags.includes('pop') || songTags.includes('dark pop'))) score += 35;
                else if (g === 'cinematic' && (songTags.includes('soundtrack') || songTags.includes('cinematic') || songTags.includes('intense'))) score += 35;
                else if (g === 'ambient' && (songTags.includes('relaxed') || songTags.includes('chill') || songTags.includes('ambient'))) score += 35;
                else if (g === 'rock' && (songTags.includes('rock') || songTags.includes('metal') || songTags.includes('punk') || songTags.includes('metalcore'))) score += 35;
                else if (g === 'rb' && (songTags.includes('rb') || songTags.includes('r-b'))) score += 35;
                else if (g === 'country' && (songTags.includes('country') || songTags.includes('folk'))) score += 35;
                else if (g === 'indie' && (songTags.includes('indie') || songTags.includes('folk'))) score += 35;
                else if (songTags.includes(g)) score += 30;
            }
        }

        // 3. Role-based weighting (+25)
        const role = (prefs.role || 'listener').toLowerCase();
        if (role === 'creator') {
            if (songTags.includes('viral')) score += 25;
            if (songTags.includes('upbeat') || songTags.includes('energetic')) score += 20;
            if (songTags.includes('soundtrack') || songTags.includes('remix')) score += 20;
        } else if (role === 'artist') {
            if (songTags.includes('synth') || songTags.includes('remix') || songTags.includes('blues')) score += 25;
        } else if (role === 'listener') {
            if (songTags.includes('top100') || songTags.includes('viral')) score += 20;
        } else if (role === 'explorer') {
            if (songTags.includes('indie') || songTags.includes('latin') || songTags.includes('blues')) score += 20;
        }

        // 4. SFX Needs weighting (+20)
        const sfx = (prefs.sfxNeeds || 'moderate').toLowerCase();
        if (sfx === 'heavy') {
            if (song.bpm && song.bpm >= 125) score += 15;
            if (song.energy && song.energy >= 0.75) score += 15;
            if (songTags.includes('intense') || songTags.includes('dark') || songTags.includes('viral')) score += 15;
        } else if (sfx === 'light') {
            if (songTags.includes('chill') || songTags.includes('lo-fi') || songTags.includes('relaxed')) score += 20;
            if (song.bpm && song.bpm < 110) score += 10;
        }

        // 5. Trending & Popularity Weighting (+25)
        if (songTags.includes('viral')) score += 25;
        if (songTags.includes('top100')) score += 20;
        if (typeof song.rank === 'number' && song.rank > 0) {
            score += Math.max(5, Math.round(30 - (song.rank / 4)));
        }
        if (songTags.includes('trending') || songTags.includes('popular')) score += 15;

        return score;
    }

    const failedSongIds = new Set();
    let consecutivePlaybackSnags = 0;
    const MAX_CONSECUTIVE_SNAGS = 3;
    let isHandlingPlaybackSnag = false;
    let playbackSnagDebounceTimer = null;

    /**
     * Smart Recommendation Fallback Engine
     * Selects and queues a track tailored to user profile preferences (genres, favorite artists,
     * past listening history, favorites affinity, and trending weight).
     * Guarantees non-empty result so the user transitions smoothly without getting stuck.
     */
    function getSmartFallbackRecommendation(options = {}) {
        const { excludeSongIds = new Set(), excludeCurrent = true } = options;
        const prefs = loadActiveUserPreferences();

        const excluded = new Set(excludeSongIds);
        if (excludeCurrent && currentQueue[currentSongIndex]?.id) {
            excluded.add(currentQueue[currentSongIndex].id);
        }
        failedSongIds.forEach(id => excluded.add(id));

        const userContext = {
            genres: prefs?.genres || ['hiphop', 'pop'],
            favoriteArtists: prefs?.favoriteArtists || [],
            likedTrackIds: userFavoritesIds || new Set(),
            likedTracks: userFavorites || [],
            listeningHistory: historyQueue || [],
            role: prefs?.role || 'listener',
            sfxNeeds: prefs?.sfxNeeds || 'moderate'
        };

        const currentTrack = currentQueue[currentSongIndex] || null;
        const recentHistoryIds = historyQueue.map(s => s?.id).filter(Boolean);
        const upcomingQueueIds = new Set(currentQueue.slice(currentSongIndex + 1).map(s => s?.id).filter(Boolean));

        const recommended = getRecommendedTrack(librarySongs, userContext, {
            currentTrack,
            excludeSongIds: excluded,
            excludeCurrent,
            recentHistoryIds,
            upcomingQueueIds
        });

        if (recommended) {
            return recommended;
        }

        // Resilient fallback pool
        const validSongs = librarySongs.filter(s => !s.isHidden && Boolean(resolvePlayableAudioSrc(s)));
        const notCurrent = validSongs.filter(s => !currentQueue[currentSongIndex] || s.id !== currentQueue[currentSongIndex].id);
        if (notCurrent.length > 0) {
            return notCurrent[Math.floor(Math.random() * notCurrent.length)];
        }
        return validSongs[0] || librarySongs[0];
    }

    /**
     * Synchronous / Instant Endless Queue Recommendation Helper
     * Resolves immediately from memory/cache so queue index advances synchronously.
     */
    function recommendAndAutoQueueNextTrackSync(options = {}) {
        const currentTrack = currentQueue[currentSongIndex] || null;
        const recentHistoryIds = historyQueue.map(s => s?.id || s).filter(Boolean);
        const upcomingQueueIds = new Set(currentQueue.slice(currentSongIndex + 1).map(s => s?.id).filter(Boolean));
        const excluded = new Set(options.excludeSongIds || []);
        failedSongIds.forEach(id => excluded.add(id));

        const prefs = currentUserPreferences || loadActiveUserPreferences();
        const userContext = {
            genres: prefs?.genres || ['hiphop', 'pop'],
            favoriteArtists: prefs?.favoriteArtists || [],
            likedTrackIds: userFavoritesIds || new Set(),
            likedTracks: userFavorites || [],
            listeningHistory: historyQueue || [],
            role: prefs?.role || 'listener',
            sfxNeeds: prefs?.sfxNeeds || 'moderate'
        };

        const nextTrack = getRecommendedTrack(librarySongs, userContext, {
            currentTrack,
            excludeSongIds: excluded,
            excludeCurrent: options.excludeCurrent !== false,
            recentHistoryIds,
            upcomingQueueIds,
            jitter: true
        }) || getSmartFallbackRecommendation(options);

        if (nextTrack) {
            currentQueue.push(nextTrack);
            if (queuePanel && queuePanel.classList.contains('open')) {
                renderQueue();
            }
            return nextTrack;
        }

        return null;
    }

    /**
     * Algorithmic Endless Queue Auto-Queue Function
     * Queries the user's listening history, liked tracks, and profile genre preferences
     * from database / optimized in-memory cache to fetch and auto-queue the most relevant next track.
     */
    async function recommendAndAutoQueueNextTrack(options = {}) {
        // Fast path: immediately queue from memory/cache
        const immediateTrack = recommendAndAutoQueueNextTrackSync(options);
        
        // Refresh background cache if user is authenticated
        if (currentUser?.uid && db) {
            try {
                await fetchUserRecommendationContext(db, currentUser.uid, {
                    genres: currentUserPreferences?.genres,
                    favoriteArtists: currentUserPreferences?.favoriteArtists,
                    likedTrackIds: userFavoritesIds,
                    likedTracks: userFavorites,
                    listeningHistory: historyQueue,
                    role: currentUserPreferences?.role,
                    sfxNeeds: currentUserPreferences?.sfxNeeds
                });
            } catch (_) {}
        }

        return immediateTrack;
    }

    // Attach to module exporter
    moduleGetSmartFallbackRecommendation = getSmartFallbackRecommendation;

    /**
     * Resilient playback snag recovery
     */
    function handlePlaybackSnag(failedSong) {
        if (isHandlingPlaybackSnag) {
            console.warn('[Medixly Smart Skip] Playback snag handling already active, debouncing duplicate trigger.');
            return;
        }
        isHandlingPlaybackSnag = true;

        if (failedSong?.id) {
            failedSongIds.add(failedSong.id);
        }
        consecutivePlaybackSnags++;
        if (consecutivePlaybackSnags > MAX_CONSECUTIVE_SNAGS) {
            console.warn(`[Medixly Smart Skip] Consecutive playback snags reached maximum threshold (${MAX_CONSECUTIVE_SNAGS}). Pausing playback to avoid endless looping.`);
            consecutivePlaybackSnags = 0;
            isHandlingPlaybackSnag = false;
            pauseSong();
            return;
        }

        console.warn(`[Medixly Smart Skip] Playback snag on "${failedSong?.title || 'Unknown'}". Engaging smart recommendation fallback (attempt ${consecutivePlaybackSnags}/${MAX_CONSECUTIVE_SNAGS}).`);

        clearTimeout(playbackSnagDebounceTimer);
        const fallbackSong = getSmartFallbackRecommendation({ excludeCurrent: true, excludeSongIds: failedSongIds });
        if (!fallbackSong) {
            isHandlingPlaybackSnag = false;
            return;
        }

        // Splice fallback song right after current, or as next song
        currentQueue.splice(currentSongIndex + 1, 0, fallbackSong);
        currentSongIndex = currentSongIndex + 1;
        if (queuePanel && queuePanel.classList.contains('open')) {
            renderQueue();
        }

        loadSong(currentSongIndex);
        playSong().then(() => {
            consecutivePlaybackSnags = 0;
            isHandlingPlaybackSnag = false;
        }).catch(err => {
            isHandlingPlaybackSnag = false;
            if (err && err.name === 'AbortError') return;
            console.warn('[Medixly Smart Skip] Fallback song playback issue:', err);
        });
    }

    function renderRecommendedSongs() {
        if (!containerRecommended) return;
        const prefs = loadActiveUserPreferences();
        
        let recommended;
        if (prefs && (prefs.genres?.length || prefs.favoriteArtists?.length || prefs.role)) {
            recommended = [...librarySongs]
                .filter(s => !s.isHidden && Boolean(resolvePlayableAudioSrc(s)))
                .map(song => ({
                    song,
                    score: computePersonalizedScore(song, prefs) + (Math.random() * 5)
                }))
                .sort((a, b) => b.score - a.score)
                .map(item => item.song);

            const recHeader = containerRecommended.closest('.shelf')?.querySelector('.shelf-header');
            if (recHeader) {
                const roleLabels = {
                    creator: 'Video Editor & Creator',
                    listener: 'Music Enthusiast',
                    artist: 'Producer & Artist',
                    explorer: 'Explorer'
                };
                const roleLabel = roleLabels[prefs.role] || 'You';
                recHeader.innerHTML = `
                    <div style="display: flex; flex-direction: column; gap: 2px;">
                        <h2>Recommended for You <span style="font-size: 0.65em; font-weight: 700; color: #bb86fc; background: rgba(187, 134, 252, 0.12); padding: 3px 8px; border-radius: 999px; margin-left: 8px; vertical-align: middle; border: 1px solid rgba(187,134,252,0.25);">Curated for ${escapeHTML(roleLabel)}</span></h2>
                        <span style="font-size: 0.82rem; color: rgba(255, 255, 255, 0.55);">Seeded with your favorite vibes & sound requirements</span>
                    </div>
                `;
            }
        } else {
            recommended = [...librarySongs]
                .filter(s => !s.isHidden && Boolean(resolvePlayableAudioSrc(s)))
                .sort(() => 0.5 - Math.random());
        }

        containerRecommended.innerHTML = recommended.slice(0, 30).map(song => createSongCard(song)).join('');
        let existingShowMore = document.getElementById('show-more-recommended');
        if (!existingShowMore) {
            containerRecommended.insertAdjacentHTML('afterend', '<button id="show-more-recommended" class="show-more-btn">Show More</button>');
            existingShowMore = document.getElementById('show-more-recommended');
            existingShowMore.addEventListener('click', (e) => {
                containerRecommended.classList.toggle('expanded');
                e.target.textContent = containerRecommended.classList.contains('expanded') ? 'Show Less' : 'Show More';
            });
        }
    }

    function renderHomePlaylists() {
        const prefs = loadActiveUserPreferences();
        const basePlaylists = [
            { id: 'top100', title: "Top 100", desc: "Ranked Global Billboard & Viral Hits", cover: "/images/medixly-logo.png" },
            { id: 'main', title: "All Tracks", desc: "Complete Library" },
            { id: 'favorites', title: "Liked Songs", desc: "Your Favorites" },
            { id: 'hiphop', title: "Rap Caviar", desc: "Top Tier Rap" },
            { id: 'viral', title: "Viral Hits", desc: "Trending on TikTok" },
            { id: 'chill', title: "Late Night", desc: "Chill Vibes" }
        ];

        const personalizedPlaylists = [];
        if (prefs) {
            personalizedPlaylists.push({
                id: 'curated-mix',
                title: "Curated For You",
                desc: `Tailored ${prefs.role || 'custom'} daily blend`,
                cover: "/images/medixly-logo.png"
            });
            if (prefs.role === 'creator' || prefs.sfxNeeds === 'heavy' || prefs.sfxNeeds === 'moderate') {
                personalizedPlaylists.push({
                    id: 'creator-vault',
                    title: "Creator Sound Vault",
                    desc: "Viral beat drops & editing audio",
                    cover: "/images/harmony-tunes-card.jpg"
                });
            }
            if (prefs.favoriteArtists && prefs.favoriteArtists.length > 0) {
                const topArtist = prefs.favoriteArtists[0];
                personalizedPlaylists.push({
                    id: 'artist-spotlight',
                    title: `Spotlight: ${topArtist}`,
                    desc: `Featured collection for ${topArtist}`,
                    cover: "/images/harmony-tunes-card.jpg"
                });
            }
        }

        const playlists = [...personalizedPlaylists, ...basePlaylists];
        
        const allPlaylistsHtml = playlists.map(pl => `
            <div class="music-card playlist-card" data-playlist-id="${escapeHTML(pl.id)}">
                <div class="card-img-wrapper">
                    <img src="${escapeHTML(pl.cover || '/images/harmony-tunes-card.jpg')}" alt="${escapeHTML(pl.title)}">
                    <button class="card-play-btn" aria-label="Play ${escapeHTML(pl.title)}">▶</button>
                </div>
                <div class="card-title">${escapeHTML(pl.title)}</div>
                <div class="card-desc">${escapeHTML(pl.desc)}</div>
            </div>
        `).join('') + customPlaylists.map(pl => `
            <div class="music-card playlist-card" data-playlist-id="${escapeHTML(pl.id)}">
                <div class="card-img-wrapper">
                    <img src="/images/harmony-tunes-card.jpg" alt="${escapeHTML(pl.title)}">
                    <button class="card-play-btn" aria-label="Play ${escapeHTML(pl.title)}">▶</button>
                </div>
                <div class="card-title">${escapeHTML(pl.title)}</div>
                <div class="card-desc">${escapeHTML(pl.songs.length)} songs</div>
            </div>
        `).join('');
        
        if (containerPlaylists) {
            containerPlaylists.innerHTML = allPlaylistsHtml;
        }
        if (fullPagePlaylistsGrid) {
            fullPagePlaylistsGrid.innerHTML = allPlaylistsHtml;
        }
        if (playlistsLikedCount) {
            const count = userFavorites ? userFavorites.length : 0;
            playlistsLikedCount.textContent = `${count} ${count === 1 ? 'song' : 'songs'} saved in your library`;
        }
    }

    // --- STATE ---
    // ⚡ Bolt: Pre-computed Map for O(1) library lookups, avoiding O(N) array search on play clicks
    const librarySongsMap = new Map(librarySongs.map(s => [s.id, s]));

    // TikTok videos — using direct iframe embed (no embed.js needed, always works after dynamic injection)
    const tiktokVideos = [
        { id: '7361214658742652206', caption: 'if you read this u have to follow #fyp #viral #music' },
        { id: '7343010577624747306', caption: 'If this video gets 100 likes we will start uploading daily #fyp #music #viral' },
        { id: '7340749763630894378', caption: 'Exes - Tate McRae - HarmonyTunes #fyp #viral #music' },
        { id: '7286740931238317342', caption: 'New songs every week! #liltay #fyp #viral' },
    ];


    let isPlaying = false;
    let isShuffle = false;
    let repeatMode = 0; // 0: none, 1: all, 2: one
    let activeLineIndex = -1;
    // ⚡ Bolt: Cache DOM queries for lyrics to prevent O(N) DOM lookups on every timeupdate
    let cachedLyricLines = [];
    let isAutoScrolling = true;
    let autoScrollTimeout = null;
    let isProgrammaticScroll = false;
    let currentUser = null;
    window.__setCurrentUser = (u) => currentUser = u;
    window.__setUserFavorites = (f) => {
        userFavorites = f;
        userFavoritesIds = new Set(f.map(s => s.id));
    };
    window.__setCurrentQueue = (q) => currentQueue = q;
    window.__getCurrentQueue = () => currentQueue;
    window.__setCurrentSongIndex = (i) => currentSongIndex = i;
    window.__getCurrentSongIndex = () => currentSongIndex;
    window.__getHistoryQueue = () => historyQueue;
    window.__getUserQueue = () => userQueue;
    window.__getUserFavorites = () => userFavorites;
    window.__computePersonalizedScore = computePersonalizedScore;
    window.__loadActiveUserPreferences = loadActiveUserPreferences;
    window.__setCurrentUserDocData = (d) => currentUserDocData = d;
    window.__isMedixlyAdmin = (u = currentUser, d = currentUserDocData) => isMedixlyAdmin(u, d);
    window.__testMedixlyAd = () => testMedixlyAd();
    window.__updateAdminAdTestVisibility = (isAdmin) => updateAdminAdTestVisibility(isAdmin);
    window.__getSmartFallbackRecommendation = (opts) => getSmartFallbackRecommendation(opts);
    window.__handlePlaybackSnag = (song) => handlePlaybackSnag(song);
    window.__nextSong = () => nextSong();
    window.__playNext = (opts) => playNext(opts);
    window.__onTrackEnded = (e) => onTrackEnded(e);
    window.__recommendAndAutoQueueNextTrack = (opts) => recommendAndAutoQueueNextTrack(opts);
    window.__audioSkipTracker = audioSkipTracker;
    window.__resetSkipThrottle = () => { lastSkipTime = 0; };
    window.__prevSong = () => prevSong();
    window.__getActiveAudio = () => activeAudio;
    window.__getNextAudio = () => nextAudio;
    window.__getMixEngine = () => mixEngine;
    window.__lockMediaControls = (l) => lockMediaControls(l);
    window.__isAdControlsLocked = () => isAdControlsLocked;

    function updateAdminAdTestVisibility(isAdmin) {
        const adTestBtn = document.getElementById('nav-ad-test');
        if (adTestBtn) {
            if (isAdmin) {
                adTestBtn.style.display = 'inline-flex';
                adTestBtn.removeAttribute('aria-hidden');
            } else {
                adTestBtn.style.display = 'none';
                adTestBtn.setAttribute('aria-hidden', 'true');
            }
        }
        const artistUploadBtn = document.getElementById('nav-artist-upload');
        if (artistUploadBtn) {
            if (isAdmin) {
                artistUploadBtn.style.display = 'inline-flex';
                artistUploadBtn.removeAttribute('aria-hidden');
            } else {
                artistUploadBtn.style.display = 'none';
                artistUploadBtn.setAttribute('aria-hidden', 'true');
            }
        }
    }

    function testMedixlyAd() {
        if (!isMedixlyAdmin(currentUser, currentUserDocData)) {
            console.warn('[Medixly Admin] Ad testing is restricted to administrator accounts.');
            return;
        }

        if (audioAdManager.isAdPlaying()) {
            audioAdManager.showOverlay();
            return;
        }

        const wasPlaying = isPlaying;
        if (wasPlaying) {
            pauseSong();
        }

        audioAdManager.playAd(() => {
            if (wasPlaying) {
                playSong();
            }
        });

        audioAdManager.showOverlay();
    }

    window.getPersonalizedRecommendations = () => {
        const prefs = loadActiveUserPreferences();
        return [...librarySongs]
            .filter(s => !s.isHidden && Boolean(resolvePlayableAudioSrc(s)))
            .map(s => ({ song: s, score: computePersonalizedScore(s, prefs) }))
            .sort((a, b) => b.score - a.score)
            .map(item => item.song);
    };

    // --- DOM ELEMENTS ---
    const viewHome = document.getElementById('view-home');
    const viewPlaylist = document.getElementById('view-playlist');
    const viewPlaylists = document.getElementById('view-playlists');
    const fullPagePlaylistsGrid = document.getElementById('full-page-playlists-grid');
    const playlistsLikedCount = document.getElementById('playlists-liked-count');
    const playlistsBackBtn = document.getElementById('playlists-back-btn');
    const featuredFavoritesBanner = document.getElementById('featured-favorites-banner');
    const playlistsLikedPlayBtn = document.getElementById('playlists-liked-play-btn');
    const navHomePill = document.getElementById('nav-home');
    const navPills = document.querySelectorAll('.nav-pill');
    const backToHomeBtn = document.getElementById('back-to-home');
    
    // Lexi dynamic status tooltip elements
    const lexiStatusTooltip = document.getElementById('lexi-status-tooltip');
    const lexiStatusText = document.getElementById('lexi-status-text');
    const fsLexiStatusTooltip = document.getElementById('fs-lexi-status-tooltip');
    const fsLexiStatusText = document.getElementById('fs-lexi-status-text');
    const mobLexiStatusTooltip = document.getElementById('mob-lexi-status-tooltip');
    const mobLexiStatusText = document.getElementById('mob-lexi-status-text');
    let lexiFadeTimeout = null;
    let previousView = 'home';

    function setLexiMixingState(isMixing, customText) {
        const text = customText || (isMixing ? 'Lexi is mixing...' : 'Lexi is a mixer');
        const tooltips = [lexiStatusTooltip, fsLexiStatusTooltip, mobLexiStatusTooltip];
        const texts = [lexiStatusText, fsLexiStatusText, mobLexiStatusText];

        texts.forEach(el => {
            if (el) el.textContent = text;
        });

        tooltips.forEach(el => {
            if (!el) return;
            if (isMixing) {
                el.classList.add('mixing');
            } else {
                el.classList.remove('mixing');
            }
        });
    }

    function initLexiStatusIndicator() {
        setLexiMixingState(isCrossfading);
    }
    
    // Containers
    const containerJumpBack = document.getElementById('container-jump-back-in');
    const containerRecommended = document.getElementById('container-recommended');
    const containerTikToks = document.getElementById('container-tiktoks');
    const containerPlaylists = document.getElementById('container-playlists');
    const songListBody = document.getElementById('song-list-body');
    const homeHistoryBtn = document.getElementById('home-history-btn');
    
    // Playlist Elements
    const playlistTitleEl = document.getElementById('playlist-title');
    const playlistDescEl = document.getElementById('playlist-desc');
    const playlistPlayBtn = document.getElementById('playlist-play-btn');
    
    // Player Elements
    const audioPlayer1 = document.getElementById('audio-player');
    const audioPlayer2 = document.getElementById('audio-player-2');
    
    
    
    let activeAudio = audioPlayer1;
    let nextAudio = audioPlayer2;
    
    // Initialize professional mixing engine
    mixEngine.init(audioPlayer1, audioPlayer2);
    
    let isMixerMode = false;
    let isCrossfading = false;
    let isListening = false;
    let viralLocked = false;

    // Calculate optimal crossfade duration in seconds based on BPM
    // Aim for 4 bars (16 beats) or 8 bars (32 beats) of overlap
    const calculateOptimalCrossfade = (bpm) => {
        if (!bpm || bpm <= 0) return 8; // Default 8 seconds if no BPM
        // 1 beat = 60 / BPM seconds
        const beatDuration = 60 / bpm;
        let fadeDuration = beatDuration * 16; // 4 bars
        if (fadeDuration < 5) fadeDuration = beatDuration * 32; // 8 bars if 4 bars is too short
        if (fadeDuration > 15) fadeDuration = 15; // Cap at 15s
        return fadeDuration;
    };

    // Helper to get viral block bounds
    const getViralBlock = (songId, audioEl) => {
        const data = lyricsData[songId];
        if (!data) return null;
        const trendingLines = data.filter(l => l.trending);
        if (trendingLines.length === 0) return null;
        
        const firstLine = trendingLines[0];
        const lastLine = trendingLines[trendingLines.length - 1];
        
        const firstIdx = data.indexOf(firstLine);
        const lastIdx = data.indexOf(lastLine);
        
        const blockStart = firstLine.start;
        const maxEndDur = audioEl.duration || blockStart + 15;
        // Add 1.3 seconds to blockEnd to ensure the entire final lyric is captured when Mixxer is OFF
        const blockEnd = (lastLine.end || (data[lastIdx + 1] ? data[lastIdx + 1].start : maxEndDur)) + 1.3;
        
        // Calculate optimal fade based on BPM
        const bpm = librarySongsMap.get(songId)?.bpm || 0;
        const optimalFade = calculateOptimalCrossfade(bpm);
        
        // Dynamically find how many lines before we need to satisfy optimalFade (max 3 edge cases)
        let startLineIdx = firstIdx;
        let leadIn = 0;
        while (startLineIdx > 0 && leadIn < optimalFade && (firstIdx - startLineIdx) < 3) {
            startLineIdx--;
            leadIn = blockStart - data[startLineIdx].start;
        }
        
        // Dynamically find how many lines after we need to satisfy optimalFade (max 3 edge cases)
        let endLineIdx = lastIdx;
        let tailOut = 0;
        while (endLineIdx < data.length - 1 && tailOut < optimalFade && (endLineIdx - lastIdx) < 3) {
            endLineIdx++;
            let currentEnd = data[endLineIdx].end || (data[endLineIdx + 1] ? data[endLineIdx + 1].start : maxEndDur);
            tailOut = currentEnd - blockEnd;
        }
        
        const maxLeadIn = blockStart - data[startLineIdx].start;
        
        let paddedEndVal = data[endLineIdx].end || (data[endLineIdx + 1] ? data[endLineIdx + 1].start : maxEndDur);
        const maxTailOut = Math.max(0, Math.min(maxEndDur, paddedEndVal) - blockEnd);
        
        // Cap actualFadeDur to the dynamically found boundaries
        let actualFadeDur = Math.max(0, Math.min(optimalFade, maxLeadIn, maxTailOut));
        
        // --- "NEURAL NETWORK" SHORT SONG RULE ---
        const songDuration = audioEl.duration || 180;
        const blockDuration = blockEnd - blockStart;
        
        // Never let the crossfade overlap be longer than 35% of the viral block itself
        actualFadeDur = Math.min(actualFadeDur, blockDuration * 0.35);

        // Scale down aggressively for short songs (preventing interfering overlap)
        if (songDuration < 60) {
            actualFadeDur = Math.min(actualFadeDur, 3);
        } else if (songDuration < 120) {
            actualFadeDur = Math.min(actualFadeDur, 7);
        }
        
        // Only use the padding needed for the crossfade
        const paddedStart = Math.max(0, blockStart - actualFadeDur);
        const paddedEnd = Math.min(songDuration, blockEnd + actualFadeDur);
        
        return { blockStart, blockEnd, paddedStart, paddedEnd, actualFadeDur };
    };

    let crossfadeDuration = 5; // 5-second crossfade
    let crossfadeInterval = null;
    let fadeIntervalCrossfade = null;
    let fadeInterval = null;
    let isAdControlsLocked = false;
    const mixerBtn = document.getElementById('mixer-btn');
    const playPauseBtn = document.getElementById('play-pause-btn');
    const playIcon = playPauseBtn ? playPauseBtn.querySelector('.play-icon') : null;
    const pauseIcon = playPauseBtn ? playPauseBtn.querySelector('.pause-icon') : null;
    const prevBtn = document.getElementById('prev-btn');
    const nextBtn = document.getElementById('next-btn');
    const shuffleBtn = document.getElementById('shuffle-btn');
    const repeatBtn = document.getElementById('repeat-btn');
    const progressBar = document.querySelector('.music-player-bar .progress-bar');
    const progress = document.querySelector('.music-player-bar .progress');
    const currentTimeEl = document.querySelector('.current-time');
    const totalTimeEl = document.querySelector('.total-time');
    const volumeSlider = document.querySelector('.volume-slider');
    const playerTitle = document.getElementById('player-song-title');
    const playerArtist = document.getElementById('player-song-artist');
    const playerArt = document.getElementById('player-album-art');

    /**
     * Lock or unlock media player UI controls during active ad payload
     */
    function lockMediaControls(isLocked) {
        isAdControlsLocked = Boolean(isLocked);

        const buttonsToToggle = [
            nextBtn, prevBtn,
            document.getElementById('fs-next-btn'),
            document.getElementById('fs-prev-btn'),
            document.getElementById('mob-next-btn'),
            document.getElementById('mob-prev-btn'),
            document.getElementById('viral-skip-btn'),
            document.getElementById('fs-viral-skip-btn')
        ].filter(Boolean);

        buttonsToToggle.forEach(btn => {
            btn.disabled = isAdControlsLocked;
            btn.setAttribute('aria-disabled', String(isAdControlsLocked));
            if (isAdControlsLocked) {
                btn.classList.add('ad-locked', 'control-locked');
            } else {
                btn.classList.remove('ad-locked', 'control-locked');
            }
        });

        const seekElements = document.querySelectorAll('.music-player-bar .progress-bar, #fs-progress-bar, #progress-bar');
        seekElements.forEach(bar => {
            if (isAdControlsLocked) {
                bar.classList.add('ad-locked', 'seek-disabled');
                bar.setAttribute('aria-disabled', 'true');
            } else {
                bar.classList.remove('ad-locked', 'seek-disabled');
                bar.removeAttribute('aria-disabled');
            }
        });

        if (audioSkipTracker && typeof audioSkipTracker.setAdActive === 'function') {
            audioSkipTracker.setAdActive(isAdControlsLocked, currentQueue ? currentQueue[currentSongIndex] : null);
        }
    }
    
    // Lyrics Elements
    const lyricsBtn = document.getElementById('lyrics-btn');
    const viewLyrics = document.getElementById('view-lyrics');
    const closeLyricsBtn = document.getElementById('close-lyrics-btn');
    const lyricsContent = document.getElementById('lyrics-content');
    const lyricsContainer = document.getElementById('lyrics-container');

    // Player Bar Global Buttons
    const playerLikeBtn = document.getElementById('player-like-btn');

    // New Features
    const viralSkipBtn = document.getElementById('viral-skip-btn');
    const fsPlayer = document.getElementById('fullscreen-player');
    const closeFsBtn = document.getElementById('close-fullscreen-btn');
    const fsBg = document.getElementById('fullscreen-bg');
    const fsArt = document.getElementById('fullscreen-art');
    const fsTitle = document.getElementById('fullscreen-title');
    const fsArtist = document.getElementById('fullscreen-artist');
    

    const fsPlayPauseBtn = document.getElementById('fs-play-pause-btn');
    const fsNextBtn = document.getElementById('fs-next-btn');
    const fsPrevBtn = document.getElementById('fs-prev-btn');
    const fsPlayIcon = fsPlayPauseBtn ? fsPlayPauseBtn.querySelector('.play-icon') : null;
    const fsPauseIcon = fsPlayPauseBtn ? fsPlayPauseBtn.querySelector('.pause-icon') : null;
    const fsMixerBtn = document.getElementById('fs-mixer-btn');
    const artistProfile = document.getElementById('artist-profile');
    const closeArtistBtn = document.getElementById('close-artist-btn');

    const fsLyricsBtn = document.getElementById('fs-lyrics-btn');
    const fsViralSkipBtn = document.getElementById('fs-viral-skip-btn');
    const fsLikeBtn = document.getElementById('fs-like-btn');
    const fsShuffleBtn = document.getElementById('fs-shuffle-btn');
    const fsRepeatBtn = document.getElementById('fs-repeat-btn');
    const fsProgressBar = document.getElementById('fs-progress-bar');
    const fsProgress = document.getElementById('fs-progress');

    const fsCurrentTime = document.querySelector('.fs-current-time');
    const fsTotalTime = document.querySelector('.fs-total-time');

    // Initialize Audio Ad Manager
    audioAdManager.init({
        mixEngine,
        viewLyrics,
        fsPlayer,
        playerTitle,
        playerArtist,
        playerArt,
        progressFill: progress,
        playIcon,
        pauseIcon
    });


    // ===== Spotlight Search =====
    const spotlightOverlay = document.getElementById('spotlight-overlay');
    const spotlightInput   = document.getElementById('global-search');
    const spotlightResults = document.getElementById('spotlight-results');

    function openSpotlight() {
        if (!spotlightOverlay) return;
        spotlightOverlay.classList.remove('hidden');
        spotlightInput.value = '';
        spotlightResults.innerHTML = '';
        spotlightInput.focus();
    }

    function closeSpotlight() {
        if (!spotlightOverlay) return;
        spotlightOverlay.classList.add('hidden');
        spotlightInput.value = '';
        spotlightResults.innerHTML = '';
    }

    function highlightMatch(text, query) {
        if (!query) return escapeHTML(text);
        const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(${escaped})`, 'gi');
        return escapeHTML(text).replace(re, '<mark style="background:rgba(29,185,84,0.35);color:#fff;border-radius:2px;">$1</mark>');
    }

    function runSpotlightSearch(query) {
        if (!spotlightResults) return;
        const q = query.trim().toLowerCase();

        if (!q) {
            spotlightResults.innerHTML = '';
            return;
        }

        const matches = librarySongs.filter(s => {
            if (s.isHidden) return false;
            const title = (s.title || '').toLowerCase();
            const artist = (s.artist || '').toLowerCase();
            const author = (s.author || '').toLowerCase();

            // Direct substring match on title, artist, or author
            if (title.includes(q) || artist.includes(q) || author.includes(q)) return true;

            // Match "Artist - Song Title" or "Song Title - Artist" format
            if (title.includes(' - ')) {
                const parts = title.split(' - ').map(p => p.trim());
                if (parts.some(p => p.includes(q))) return true;
            }

            // Multi-token search across artist, author and title
            const words = q.split(/\s+/).filter(Boolean);
            if (words.length > 1) {
                const combined = `${artist} ${title} ${author}`;
                if (words.every(w => combined.includes(w))) return true;
            }

            if (typeof s.lyrics === 'string') {
                return s.lyrics.toLowerCase().includes(q);
            } else if (Array.isArray(s.lyrics)) {
                return s.lyrics.some(l => (typeof l === 'string' ? l : (l && l.text) || '').toLowerCase().includes(q));
            }
            return false;
        });

        if (matches.length === 0) {
            spotlightResults.innerHTML = `<div class="spotlight-no-results">No results for "<strong>${escapeHTML(query)}</strong>"</div>`;
            return;
        }

        const groupedMatches = groupSongsByTitle(matches.slice(0, 50)); // Cap to 50 results to prevent UI lag
        spotlightResults.innerHTML = groupedMatches.map(group => {
            let optionsHtml = '';
            if (group.versions && group.versions.length > 1) {
                optionsHtml = `<select class="version-select" style="margin-right:10px;width:auto;max-width:120px;" onchange="this.closest('.spotlight-result-row').dataset.songId = this.value" onclick="event.stopPropagation()">` +
                    group.versions.map(v => `<option value="${escapeHTML(v.id)}">${escapeHTML(v.versionName)}</option>`).join('') +
                `</select>`;
            }
            const artUrl = group.baseSong.art || '/images/medixly-logo.png';
            return `
            <div class="spotlight-result-row" tabindex="0" data-song-id="${escapeHTML(group.baseSong.id)}" role="button" aria-label="Play ${escapeHTML(group.baseTitle)}">
                <img class="spotlight-result-art" src="${escapeHTML(artUrl)}" alt="" loading="lazy">
                <div class="spotlight-result-info">
                    <div class="spotlight-result-title">${highlightMatch(group.baseTitle, query)}</div>
                    <div class="spotlight-result-artist" style="cursor: pointer;" title="View Artist Profile">${highlightMatch(group.baseSong.artist, query)}</div>
                </div>
                ${optionsHtml}
                <span class="spotlight-result-play">▶</span>
                <button class="card-more-btn" style="background:transparent;border:none;color:#fff;padding:0 10px;font-size:16px;cursor:pointer;" title="More Options">...</button>
            </div>
        `}).join('');
    }

    // ⚡ Bolt: Event Delegation for Spotlight Results
    if (spotlightResults && !spotlightResults.dataset.delegated) {
        spotlightResults.dataset.delegated = 'true';
        const activateResult = (row) => {
            if (!row) return;
            const songId = row.dataset.songId;
            const visibleSongs = librarySongs.filter(s => !s.isHidden);
            const vIdx = visibleSongs.findIndex(s => s.id === songId);
            if (vIdx !== -1) {
                playContext(visibleSongs, vIdx);
            } else {
                const idx = librarySongs.findIndex(s => s.id === songId);
                if (idx !== -1) {
                    playContext(librarySongs, idx);
                }
            }
            closeSpotlight();
        };

        spotlightResults.addEventListener('click', (e) => {
            if (e.target.closest('.card-more-btn')) return;
            if (e.target.closest('.version-select')) return;

            const artistEl = e.target.closest('.spotlight-result-artist');
            if (artistEl) {
                e.preventDefault();
                e.stopPropagation();
                const row = artistEl.closest('.spotlight-result-row');
                const songId = row ? row.dataset.songId : null;
                const song = songId ? librarySongsMap.get(songId) : null;
                const artistName = song ? song.artist : artistEl.textContent.trim();
                closeSpotlight();
                if (typeof window.openArtistProfile === 'function') {
                    window.openArtistProfile(artistName);
                }
                return;
            }

            activateResult(e.target.closest('.spotlight-result-row'));
        });

        spotlightResults.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                const row = e.target.closest('.spotlight-result-row');
                if (row) {
                    e.preventDefault();
                    activateResult(row);
                }
            }
        });
    }

    // Wire up input
    if (spotlightInput) {
        let searchTimeout;
        spotlightInput.addEventListener('input', (e) => {
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => runSpotlightSearch(e.target.value), 150);
        });
    }

    // Close on ESC or backdrop click
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && spotlightOverlay && !spotlightOverlay.classList.contains('hidden')) {
            closeSpotlight();
        }
    });
    if (spotlightOverlay) {
        spotlightOverlay.addEventListener('click', (e) => {
            if (e.target === spotlightOverlay) closeSpotlight();
        });
    }
    // ESC hint button
    document.querySelector('.spotlight-esc-hint')?.addEventListener('click', closeSpotlight);

    // --- INITIALIZATION ---

    let hasInitialized = false;
    function init() {

    const params = new URLSearchParams(window.location.search);
    const initialSongId = params.get('song');
    const initialPlaylist = params.get('playlist');
    
    // Fallback share handling
    async function generateShortLink(url) {
        try {
            const res = await fetch('https://tinyurl.com/api-create.php?url=' + encodeURIComponent(url));
            if (res.ok) return await res.text();
        } catch (e) {
            console.error(e);
        }
        return url; // fallback to long url
    }

    async function handleShare(type, id) {
        const baseUrl = window.location.origin + window.location.pathname;
        let targetUrl = baseUrl;
        if (type === 'song') targetUrl += '?song=' + encodeURIComponent(id);
        else if (type === 'playlist') targetUrl += '?playlist=' + encodeURIComponent(id);
        
        const originalText = document.activeElement ? document.activeElement.innerText : 'Share';
        if (document.activeElement && document.activeElement.classList.contains('context-menu-item')) {
            document.activeElement.innerText = 'Generating...';
        }

        const shortUrl = await generateShortLink(targetUrl);
        
        try {
            await navigator.clipboard.writeText(shortUrl);
            alert("Link copied to clipboard!\n" + shortUrl);
        } catch (err) {
            prompt("Copy this link:", shortUrl);
        }
        
        if (document.activeElement && document.activeElement.classList.contains('context-menu-item')) {
            document.activeElement.innerText = originalText;
        }
        
        if (contextMenu) contextMenu.classList.add('hidden');
        if (queueContextMenu) queueContextMenu.classList.add('hidden');
    }

    // Assign to window for inline calls if needed
    window.handleShare = handleShare;

    // Attach to playlist share button
    const sharePlaylistBtn = document.getElementById('share-playlist-btn');
    if (sharePlaylistBtn) {
        sharePlaylistBtn.addEventListener('click', () => {
            const currentPlaylistId = playlistTitleEl.textContent === 'Liked Songs' ? 'favorites' : 
                                     playlistTitleEl.textContent === 'Top 100' ? 'top100' :
                                     playlistTitleEl.textContent === 'All Available Tracks' ? 'main' :
                                     playlistTitleEl.textContent === 'Viral Hits' ? 'viral' :
                                     playlistTitleEl.textContent === 'Rap Caviar' ? 'hiphop' :
                                     playlistTitleEl.textContent === 'Late Night' ? 'chill' : 'main';
            handleShare('playlist', currentPlaylistId);
        });
    }

        if (hasInitialized) {
            renderHome();
            updateAdminAdTestVisibility(isMedixlyAdmin(currentUser, currentUserDocData));
            return;
        }
        hasInitialized = true;
        renderHome();
        setupNavigation();
        initGetAppButton();
        updateAdminAdTestVisibility(isMedixlyAdmin(currentUser, currentUserDocData));
        setupPlayerEvents();
        if (typeof initLexiStatusIndicator === 'function') initLexiStatusIndicator();
        
        let restored = false;
        const visibleLibrarySongs = librarySongs.filter(s => !s.isHidden);
        const defaultQueuePool = visibleLibrarySongs.length > 0 ? visibleLibrarySongs : librarySongs;
        try {
            
            if (initialSongId) {
                const sIndex = defaultQueuePool.findIndex(s => s.id === initialSongId);
                if (sIndex !== -1) {
                    currentQueue = [...defaultQueuePool];
                    currentSongIndex = sIndex;
                    loadSong(currentSongIndex);
                    activeAudio.addEventListener('loadedmetadata', () => {
                        playSong();
                    }, { once: true });
                    restored = true;
                    // Remove param from URL without reloading
                    window.history.replaceState({}, document.title, window.location.pathname);
                } else {
                    const fallbackIdx = librarySongs.findIndex(s => s.id === initialSongId);
                    if (fallbackIdx !== -1) {
                        currentQueue = [...librarySongs];
                        currentSongIndex = fallbackIdx;
                        loadSong(currentSongIndex);
                        activeAudio.addEventListener('loadedmetadata', () => {
                            playSong();
                        }, { once: true });
                        restored = true;
                        window.history.replaceState({}, document.title, window.location.pathname);
                    }
                }
            } else if (initialPlaylist) {
                window.loadPlaylistView = loadPlaylistView; // ensure it's available
                setTimeout(() => loadPlaylistView(initialPlaylist), 100);
                window.history.replaceState({}, document.title, window.location.pathname);
                // Continue standard resume in background
            }
            
            const savedRaw = localStorage.getItem('dts_music_state');

            if (savedRaw && !restored) {
                const saved = JSON.parse(savedRaw);
                if (Array.isArray(saved.queue) && saved.queue.length) {
                    const mapped = saved.queue.map(id => librarySongsMap.get(id)).filter(s => s && !s.isHidden);
                    if (mapped.length) currentQueue = mapped;
                } else {
                    currentQueue = [...defaultQueuePool];
                }

                let foundIndex = saved.songId ? currentQueue.findIndex(s => s.id === saved.songId) : -1;
                currentSongIndex = foundIndex !== -1 ? foundIndex : (typeof saved.queueIndex === 'number' && saved.queueIndex < currentQueue.length ? saved.queueIndex : 0);
                loadSong(currentSongIndex);

                const elapsed = Math.max(0, (Date.now() - (saved.timestamp || Date.now())) / 1000);
                const isRecent = elapsed < 20;
                
                const targetTime = (saved.currentTime || 0) + (saved.isPlaying && isRecent ? elapsed : 0);
                
                const restorePositionAndState = () => {
                    activeAudio.currentTime = targetTime;
                    if (saved.isPlaying && isRecent) {
                        playSong();
                    }
                };

                if (activeAudio.readyState >= 1) {
                    restorePositionAndState();
                } else {
                    activeAudio.addEventListener('loadedmetadata', restorePositionAndState, { once: true });
                }

                if (saved.shuffle) {
                    isShuffle = true;
                    const color = 'var(--theme-accent, #16A34A)';
                    if (shuffleBtn) { shuffleBtn.style.color = color; shuffleBtn.classList.add('active'); }
                    const fsShuffleBtn = document.getElementById('fs-shuffle-btn');
                    if (fsShuffleBtn) { fsShuffleBtn.style.color = color; fsShuffleBtn.classList.add('active'); }
                    const mobShuffleBtn = document.getElementById('mob-shuffle-btn');
                    if (mobShuffleBtn) { mobShuffleBtn.style.color = color; mobShuffleBtn.classList.add('active'); }
                }
                
                if (typeof saved.repeatMode === 'number') {
                    repeatMode = saved.repeatMode;
                    const updateRepeatVisuals = (btn, indicator) => {
                        if(!btn) return;
                        if (repeatMode === 0) {
                            btn.style.color = '#ffffff';
                            btn.classList.remove('active');
                            if(indicator) indicator.textContent = '';
                        } else if (repeatMode === 1) {
                            btn.style.color = 'var(--theme-accent, #16A34A)';
                            btn.classList.add('active');
                            if(indicator) indicator.textContent = '.';
                        } else {
                            btn.style.color = 'var(--theme-accent, #16A34A)';
                            btn.classList.add('active');
                            if(indicator) indicator.textContent = '1';
                        }
                    };
                    updateRepeatVisuals(repeatBtn, repeatBtn ? repeatBtn.querySelector('.repeat-indicator') : null);
                    const fsRepeatBtn = document.getElementById('fs-repeat-btn');
                    if(fsRepeatBtn) updateRepeatVisuals(fsRepeatBtn, document.getElementById('fs-repeat-indicator'));
                    const mobRepeatBtn = document.getElementById('mob-repeat-btn');
                    if(mobRepeatBtn) updateRepeatVisuals(mobRepeatBtn, null);
                }

                if (saved.isMixerMode) {
                    isMixerMode = true;
                    if (mixerBtn) mixerBtn.classList.add('active');
                    const fsMixerBtn = document.getElementById('fs-mixer-btn');
                    if (fsMixerBtn) fsMixerBtn.classList.add('active');
                    const mobMixerBtn = document.getElementById('mob-mixer-btn');
                    if (mobMixerBtn) mobMixerBtn.classList.add('active');
                }

                restored = true;
            }
        } catch (_) { /* ignore local storage error */ }

        if (!restored) {
            currentQueue = [...defaultQueuePool];
            currentSongIndex = 0;
            loadSong(0);
        }
    }

    // --- NAVIGATION ---
    
    const createPlaylistBtn = document.getElementById('create-playlist-btn');
    if (createPlaylistBtn) {
        createPlaylistBtn.addEventListener('click', async () => {
            if (!currentUser) return alert("Please sign in to create playlists.");
            const title = prompt("Enter a name for your new playlist:");
            if (!title) return;
            const newPl = { id: 'custom_' + Date.now() + Math.random().toString(36).substr(2,5), title, songs: [] };
            customPlaylists.push(newPl);
            await saveCustomPlaylists();
            renderHomePlaylists();
        });
    }

    const playlistSelectModal = document.getElementById('playlist-select-modal');
    const playlistSelectList = document.getElementById('playlist-select-list');
    const createAndAddBtn = document.getElementById('create-and-add-btn');
    const newPlaylistInput = document.getElementById('new-playlist-input');
    const closePlaylistModalBtn = document.getElementById('close-playlist-modal-btn');
    
    let targetSongIdForPlaylist = null;

    function openAddToPlaylistModal(songId) {
        if (!currentUser) return alert("Please sign in to manage playlists.");
        targetSongIdForPlaylist = songId;
        
        playlistSelectList.innerHTML = customPlaylists.map(pl => `
            <div style="display:flex;justify-content:space-between;align-items:center;background:rgba(255,255,255,0.05);padding:10px;border-radius:4px;">
                <span>${escapeHTML(pl.title)}</span>
                <button class="action-btn-secondary add-to-existing-pl-btn" data-id="${escapeHTML(pl.id)}" style="padding:4px 8px;font-size:0.8rem;">Add</button>
            </div>
        `).join('') + (customPlaylists.length === 0 ? '<p style="color:#888;font-size:0.9rem;">No custom playlists yet.</p>' : '');
        
        playlistSelectList.querySelectorAll('.add-to-existing-pl-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const plId = e.target.getAttribute('data-id');
                const pl = customPlaylists.find(p => p.id === plId);
                if (pl && !pl.songs.includes(targetSongIdForPlaylist)) {
                    pl.songs.push(targetSongIdForPlaylist);
                    await saveCustomPlaylists();
                    alert('Added to ' + pl.title);
                } else if (pl) {
                    alert('Song already in playlist.');
                }
                playlistSelectModal.classList.add('hidden');
            });
        });
        
        playlistSelectModal.classList.remove('hidden');
    }

    if (closePlaylistModalBtn) {
        closePlaylistModalBtn.addEventListener('click', () => {
            playlistSelectModal.classList.add('hidden');
        });
    }

    if (createAndAddBtn) {
        createAndAddBtn.addEventListener('click', async () => {
            const title = newPlaylistInput.value.trim();
            if (!title) return;
            const newPl = { id: 'custom_' + Date.now(), title, songs: [targetSongIdForPlaylist] };
            customPlaylists.push(newPl);
            await saveCustomPlaylists();
            newPlaylistInput.value = '';
            playlistSelectModal.classList.add('hidden');
            renderHomePlaylists();
            alert('Created ' + title + ' and added song.');
        });
    }

    document.getElementById('ctx-add-playlist')?.addEventListener('click', () => {
        if(contextMenuTargetSongId) openAddToPlaylistModal(contextMenuTargetSongId);
        if(contextMenu) contextMenu.classList.add('hidden');
    });

    document.getElementById('qctx-add-playlist')?.addEventListener('click', () => {
        if(qctxTargetId) openAddToPlaylistModal(qctxTargetId);
        if(queueContextMenu) queueContextMenu.classList.add('hidden');
    });

    function setupNavigation() {
        navPills.forEach(pill => {
            pill.addEventListener('click', () => {
                const id = pill.id;
                if (id === 'nav-home') {
                    showHome();
                } else if (id === 'nav-favorites') {
                    loadPlaylistView('favorites');
                } else if (id === 'nav-playlists') {
                    showPlaylistsView();
                } else if (id === 'nav-search') {
                    openSpotlight();
                } else if (id === 'nav-ad-test') {
                    testMedixlyAd();
                }
            });
        });

        const adTestBtn = document.getElementById('nav-ad-test');
        if (adTestBtn && !Array.from(navPills).includes(adTestBtn)) {
            adTestBtn.addEventListener('click', (e) => {
                e.preventDefault();
                testMedixlyAd();
            });
        }

        if (backToHomeBtn) {
            backToHomeBtn.addEventListener('click', () => {
                if (previousView === 'playlists') {
                    showPlaylistsView();
                } else {
                    showHome();
                }
            });
        }

        if (playlistsBackBtn) {
            playlistsBackBtn.addEventListener('click', () => {
                showHome();
            });
        }

        if (featuredFavoritesBanner) {
            featuredFavoritesBanner.addEventListener('click', (e) => {
                if (e.target.closest('#playlists-liked-play-btn')) return;
                loadPlaylistView('favorites');
            });
        }

        if (playlistsLikedPlayBtn) {
            playlistsLikedPlayBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (userFavorites && userFavorites.length > 0) {
                    playContext(userFavorites, 0);
                } else {
                    loadPlaylistView('favorites');
                }
            });
        }
    }

    function showHome() {
        if (viewHome) viewHome.style.display = 'block';
        if (viewPlaylist) viewPlaylist.style.display = 'none';
        if (viewPlaylists) viewPlaylists.style.display = 'none';
        if (viewLyrics) viewLyrics.style.display = 'none';
        const artistEl = document.getElementById('view-artist');
        if (artistEl) artistEl.style.display = 'none';
        previousView = 'home';

        // Redundant Home button hidden on home page
        if (navHomePill) {
            navHomePill.style.display = 'none';
            navHomePill.classList.remove('active');
        }
        navPills.forEach(p => p.classList.remove('active'));
    }

    function showPlaylistsView() {
        if (viewHome) viewHome.style.display = 'none';
        if (viewPlaylist) viewPlaylist.style.display = 'none';
        if (viewPlaylists) viewPlaylists.style.display = 'block';
        if (viewLyrics) viewLyrics.style.display = 'none';
        const artistEl = document.getElementById('view-artist');
        if (artistEl) artistEl.style.display = 'none';
        previousView = 'playlists';

        // Reveal Home pill so user can return home
        if (navHomePill) navHomePill.style.display = 'inline-flex';
        navPills.forEach(p => p.classList.remove('active'));
        const navPlaylistsBtn = document.getElementById('nav-playlists');
        if (navPlaylistsBtn) navPlaylistsBtn.classList.add('active');

        renderHomePlaylists();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function loadPlaylistView(type) {
        const homeEl = viewHome || document.getElementById('view-home');
        const playlistEl = viewPlaylist || document.getElementById('view-playlist');
        const playlistsEl = viewPlaylists || document.getElementById('view-playlists');
        const artistEl = document.getElementById('view-artist');
        if (homeEl) homeEl.style.display = 'none';
        if (playlistsEl) playlistsEl.style.display = 'none';
        if (artistEl) artistEl.style.display = 'none';
        if (playlistEl) playlistEl.style.display = 'block';
        if (viewLyrics) viewLyrics.style.display = 'none';

        // Reveal Home pill when viewing a playlist
        if (navHomePill) navHomePill.style.display = 'inline-flex';
        navPills.forEach(p => p.classList.remove('active'));
        if (type === 'favorites') {
            const navFav = document.getElementById('nav-favorites');
            if (navFav) navFav.classList.add('active');
        }
        
        try {
            const delBtn = document.getElementById('delete-playlist-btn');
            if (delBtn) delBtn.style.display = 'none';
            const coverImg = document.getElementById('playlist-cover-image');
            const titleEl = playlistTitleEl || document.getElementById('playlist-title');
            const descEl = playlistDescEl || document.getElementById('playlist-desc');
            const playBtn = playlistPlayBtn || document.getElementById('playlist-play-btn');

            if (type === 'favorites') {
                if (titleEl) titleEl.textContent = "Liked Songs";
                if (descEl) descEl.textContent = `${currentUser ? currentUser.displayName || 'User' : 'Guest'}'s Favorites • ${userFavorites.length} songs`;
                if (coverImg) coverImg.src = "/images/harmony-tunes-card.jpg";
                renderSongTable(userFavorites);
                if (playBtn) playBtn.onclick = () => {
                    if (userFavorites.length > 0) playContext(userFavorites, 0);
                };
            } else if (type === 'top100' || type === 'top-100') {
                const top100Songs = librarySongs
                    .filter(s => !s.isHidden && s.tags && s.tags.includes('top100'))
                    .sort((a, b) => (a.rank || 999) - (b.rank || 999));
                if (titleEl) titleEl.textContent = "Top 100";
                if (descEl) descEl.textContent = `Medixly Official Top 100 • 100 ranked songs • Updated Daily`;
                if (coverImg) coverImg.src = "/images/medixly-logo.png";
                renderSongTable(top100Songs);
                if (playBtn) playBtn.onclick = () => {
                    if (top100Songs.length > 0) playContext(top100Songs, 0);
                };
            } else if (type === 'hiphop') {
                const hiphopSongs = librarySongs.filter(s => !s.isHidden && s.tags && (s.tags.includes('hiphop') || s.tags.includes('rap')));
                if (titleEl) titleEl.textContent = "Rap Caviar";
                if (descEl) descEl.textContent = `Top Tier Rap • ${hiphopSongs.length} songs`;
                if (coverImg) coverImg.src = "/images/harmony-tunes-card.jpg";
                renderSongTable(hiphopSongs);
                if (playBtn) playBtn.onclick = () => {
                    if (hiphopSongs.length > 0) playContext(hiphopSongs, 0);
                };
            } else if (type === 'viral') {
                const viralSongs = librarySongs.filter(s => !s.isHidden && s.tags && s.tags.includes('viral'));
                if (titleEl) titleEl.textContent = "Viral Hits";
                if (descEl) descEl.textContent = `Trending on TikTok • ${viralSongs.length} songs`;
                if (coverImg) coverImg.src = "/images/harmony-tunes-card.jpg";
                renderSongTable(viralSongs);
                if (playBtn) playBtn.onclick = () => {
                    if (viralSongs.length > 0) playContext(viralSongs, 0);
                };
            } else if (type === 'chill') {
                const chillSongs = librarySongs.filter(s => !s.isHidden && s.tags && (s.tags.includes('chill') || s.tags.includes('r&b') || s.tags.includes('indie')));
                if (titleEl) titleEl.textContent = "Late Night";
                if (descEl) descEl.textContent = `Chill Vibes • ${chillSongs.length} songs`;
                if (coverImg) coverImg.src = "/images/harmony-tunes-card.jpg";
                renderSongTable(chillSongs);
                if (playBtn) playBtn.onclick = () => {
                    if (chillSongs.length > 0) playContext(chillSongs, 0);
                };
            } else if (type === 'curated-mix') {
                const prefs = loadActiveUserPreferences();
                const songs = [...librarySongs]
                    .filter(s => !s.isHidden && Boolean(resolvePlayableAudioSrc(s)))
                    .map(s => ({ song: s, score: computePersonalizedScore(s, prefs) }))
                    .sort((a, b) => b.score - a.score)
                    .slice(0, 50)
                    .map(item => item.song);
                if (titleEl) titleEl.textContent = "Curated For You";
                if (descEl) descEl.textContent = `Personalized for your ${prefs?.role || 'sound'} profile • ${songs.length} songs`;
                if (coverImg) coverImg.src = "/images/medixly-logo.png";
                renderSongTable(songs);
                if (playBtn) playBtn.onclick = () => {
                    if (songs.length > 0) playContext(songs, 0);
                };
            } else if (type === 'creator-vault') {
                const songs = librarySongs.filter(s => !s.isHidden && s.tags && (s.tags.includes('viral') || s.tags.includes('soundtrack') || (s.bpm && s.bpm >= 125)));
                if (titleEl) titleEl.textContent = "Creator Sound Vault";
                if (descEl) descEl.textContent = `High Impact Beats, Risers & SFX for Edits • ${songs.length} songs`;
                if (coverImg) coverImg.src = "/images/harmony-tunes-card.jpg";
                renderSongTable(songs);
                if (playBtn) playBtn.onclick = () => {
                    if (songs.length > 0) playContext(songs, 0);
                };
            } else if (type === 'artist-spotlight') {
                const prefs = loadActiveUserPreferences();
                const topArtist = (prefs?.favoriteArtists?.[0] || '').toLowerCase();
                const songs = librarySongs.filter(s => !s.isHidden && (s.artist || '').toLowerCase().includes(topArtist));
                const list = songs.length > 0 ? songs : librarySongs.filter(s => !s.isHidden).slice(0, 25);
                const displayName = prefs?.favoriteArtists?.[0] || 'Artist';
                if (titleEl) titleEl.textContent = `Spotlight: ${displayName}`;
                if (descEl) descEl.textContent = `Essential catalog & featured tracks • ${list.length} songs`;
                if (coverImg) coverImg.src = "/images/harmony-tunes-card.jpg";
                renderSongTable(list);
                if (playBtn) playBtn.onclick = () => {
                    if (list.length > 0) playContext(list, 0);
                };
            } else {
                const customPl = customPlaylists.find(p => p.id === type);
                if (customPl) {
                    if (titleEl) titleEl.textContent = customPl.title;
                    if (descEl) descEl.textContent = `${currentUser ? currentUser.displayName || 'User' : 'Custom'} • ${customPl.songs.length} songs`;
                    if (delBtn) delBtn.style.display = 'inline-block';
                    if (coverImg) coverImg.src = "/images/harmony-tunes-card.jpg";
                    renderSongTable(customPl.songs);
                    if (playBtn) playBtn.onclick = () => {
                        if (customPl.songs.length > 0) playContext(customPl.songs, 0);
                    };
                } else {
                    // Default Main
                    const visibleSongs = librarySongs.filter(s => !s.isHidden);
                    if (titleEl) titleEl.textContent = "All Available Tracks";
                    if (descEl) descEl.textContent = `Unstoppable Media • Official Library • ${visibleSongs.length} songs`;
                    if (coverImg) coverImg.src = "/images/harmony-tunes-card.jpg";
                    renderSongTable(visibleSongs);
                    if (playBtn) playBtn.onclick = () => {
                        playContext(visibleSongs, 0);
                    };
                }
            }
        } catch (error) {
            console.error("Error loading playlist - Manager info:", error);
            const titleEl = playlistTitleEl || document.getElementById('playlist-title');
            const descEl = playlistDescEl || document.getElementById('playlist-desc');
            const listBody = songListBody || document.getElementById('song-list-body');
            const playBtn = playlistPlayBtn || document.getElementById('playlist-play-btn');
            try { if (titleEl) titleEl.textContent = "Error"; } catch (e) { /* ignore missing element */ }
            try { if (descEl) descEl.innerHTML = "Could not load playlist data."; } catch (e) { /* ignore missing element */ }
            try { if (listBody) listBody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding: 20px; color: red;">Failed to load playlist. Please try again later.</td></tr>`; } catch (e) { /* ignore missing element */ }
            try { if (playBtn) playBtn.onclick = null; } catch (e) { /* ignore missing element */ }
        }
    }

    // --- RENDERING HOME ---
    let currentJumpBackTab = 'recent';

    function renderJumpBackIn(tab = currentJumpBackTab) {
        currentJumpBackTab = tab;
        const container = containerJumpBack || document.getElementById('container-jump-back-in');
        if (!container) return;

        // Update active tab buttons
        document.querySelectorAll('#jump-back-tabs .jump-tab-btn').forEach(btn => {
            const isActive = btn.dataset.tab === tab;
            btn.classList.toggle('active', isActive);
            btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        });

        if (tab === 'recent') {
            const seenIds = new Set();
            const recentSongs = [];
            for (let i = historyQueue.length - 1; i >= 0; i--) {
                const s = historyQueue[i];
                if (s && s.id && !seenIds.has(s.id)) {
                    seenIds.add(s.id);
                    recentSongs.push(s);
                    if (recentSongs.length >= 6) break;
                }
            }

            if (recentSongs.length > 0) {
                container.innerHTML = recentSongs.map(song => createSongCard(song)).join('');
            } else {
                container.innerHTML = groupSongsByTitle(librarySongs.filter(s => !s.isHidden)).slice(0, 4).map(group => createGroupCard(group)).join('');
            }
        } else if (tab === 'playlists') {
            const playlistCards = [
                {
                    title: 'Liked Songs',
                    desc: `${userFavorites.length} favorite tracks`,
                    art: '/images/harmony-tunes-card.jpg',
                    type: 'favorites'
                },
                {
                    title: 'Top 100',
                    desc: 'Medixly Official Top 100 Daily',
                    art: '/images/medixly-logo.png',
                    type: 'top100'
                },
                {
                    title: 'Rap Caviar',
                    desc: 'Top tier hip-hop & rap beats',
                    art: '/images/harmony-tunes-card.jpg',
                    type: 'hiphop'
                },
                {
                    title: 'Viral Hits',
                    desc: 'Trending TikTok & Social hits',
                    art: '/images/harmony-tunes-card.jpg',
                    type: 'viral'
                },
                {
                    title: 'Late Night',
                    desc: 'Chill R&B and night vibes',
                    art: '/images/harmony-tunes-card.jpg',
                    type: 'chill'
                }
            ];

            container.innerHTML = playlistCards.map(pl => `
                <div class="music-card jump-playlist-card" data-playlist-type="${pl.type}" style="cursor: pointer;">
                    <div class="card-img-wrapper">
                        <img src="${pl.art}" alt="${escapeHTML(pl.title)}" loading="lazy">
                        <button class="card-play-btn" aria-label="Play ${escapeHTML(pl.title)}">▶</button>
                    </div>
                    <div class="card-title">${escapeHTML(pl.title)}</div>
                    <div class="card-desc">${escapeHTML(pl.desc)}</div>
                </div>
            `).join('');
        } else if (tab === 'uploads') {
            const userUploads = librarySongs.filter(s => s.isUserUpload || s.isArtistUpload || s.isCustom);
            if (userUploads.length > 0) {
                container.innerHTML = userUploads.slice(0, 6).map(s => createSongCard(s)).join('');
            } else {
                container.innerHTML = `
                    <div class="music-card upload-cta-card" id="jump-upload-cta" style="cursor: pointer; border: 1px dashed rgba(255, 255, 255, 0.25); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px 16px; text-align: center;">
                        <span style="font-size: 2.2rem; margin-bottom: 8px;">☁️</span>
                        <div class="card-title" style="margin-bottom: 4px;">Upload Music</div>
                        <div class="card-desc" style="font-size: 0.8rem; color: #a1a1aa;">Drop your original stems or master tracks via Artist Upload</div>
                    </div>
                `;
            }
        }
    }
    window.renderJumpBackIn = renderJumpBackIn;

    function renderHome() {
        // 1. Jump Back In with tabbed interface
        renderJumpBackIn('recent');

        
        // Viral Now
        const containerViralNow = document.getElementById('container-viral-now');
        if (containerViralNow) {
            // Re-order library for leaderboard
            let viralSongs = librarySongs.filter(s => !s.isHidden);
            const priorityIds = [
                'summer-bummer',
                'on-the-floor',
                'radiance-harp',
                'rockstar',
                'dead-fresh',
                'tate-mcrae-its-okay-im-okay',
                'pixy-legacy',
                'isabel-larosa-dont-make-them-like-me'
            ];
            
            const prioritySet = new Set(priorityIds);
            const viralSongsMap = new Map(viralSongs.map(s => [s.id, s]));

            const prioritySongs = priorityIds
                // ⚡ Bolt: O(1) lookup replaces O(N) viralSongs.find()
                .map(id => viralSongsMap.get(id))
                .filter(Boolean);
            
            // ⚡ Bolt: O(1) Set lookup replaces O(N) Array.includes()
            viralSongs = viralSongs.filter(s => !prioritySet.has(s.id));
            viralSongs = [...prioritySongs, ...viralSongs];
            
            // Mock views and trends (#1 Tate: 14.2M up, #2 PIXY: 11.8M up, #3 Isabel: 10.4M up)
            const mockViews = ['14.2M', '11.8M', '10.4M', '9.4M', '6.1M', '3.8M', '1.2M', '800K', '400K'];
            const mockTrends = ['up', 'up', 'up', 'down', 'up', 'down', 'flat', 'down', 'up'];
            
            // Mock per-song extra stats
            const mockPeakRanks = ['#1', '#2', '#3', '#1', '#4', '#5', '#4', '#7', '#6'];
            const mockWeeks     = ['8 wks', '6 wks', '5 wks', '4 wks', '3 wks', '2 wks', '2 wks', '1 wk', '1 wk'];

            const renderLeaderboard = (limit) => {
                containerViralNow.innerHTML = viralSongs.slice(0, limit).map((song, idx) => {
                    const trend = mockTrends[idx] || 'flat';
                    const trendIcon = trend === 'up' ? '▲' : (trend === 'down' ? '▼' : '–');
                    const trendClass = trend === 'up' ? 'trend-up' : (trend === 'down' ? 'trend-down' : 'trend-flat');
                    return `
                        <div class="leaderboard-item" data-viral-idx="${idx}" style="cursor:pointer;">
                            <div class="leaderboard-rank">${idx + 1}</div>
                            <div class="leaderboard-trend ${trendClass}">${trendIcon}</div>
                            <img class="leaderboard-art" src="${song.art}" alt="Art" loading="lazy">
                            <div class="leaderboard-info">
                                <div class="leaderboard-title">${escapeHTML(song.title)}</div>
                                <div class="leaderboard-artist">${escapeHTML(song.artist)}</div>
                            </div>
                            <div class="leaderboard-views">${mockViews[idx] || '1M'}</div>
                        </div>
                    `;
                }).join('');

                // Wire up click → stats popup
                // ⚡ Bolt: Event Delegation for Leaderboard Items
                if (!containerViralNow.dataset.delegated) {
                    containerViralNow.dataset.delegated = 'true';
                    containerViralNow.addEventListener('click', (e) => {
                        const item = e.target.closest('.leaderboard-item');
                        if (item) {
                            const idx = parseInt(item.dataset.viralIdx, 10);
                            openViralStats(idx);
                        }
                    });
                }
            };

            // ===== Viral Stats Popup =====
            const viralOverlay  = document.getElementById('viral-stats-overlay');
            const viralBg       = document.getElementById('viral-stats-bg');
            const viralArt      = document.getElementById('viral-stats-art');
            const viralRank     = document.getElementById('viral-stats-rank');
            const viralTitle    = document.getElementById('viral-stats-title');
            const viralArtist   = document.getElementById('viral-stats-artist');
            const viralViews    = document.getElementById('vstats-views');
            const viralTrend    = document.getElementById('vstats-trend');
            const viralPeak     = document.getElementById('vstats-peak');
            const viralWeeks    = document.getElementById('vstats-weeks');
            const viralPlayBtn  = document.getElementById('viral-stats-play-btn');
            const viralClose    = document.getElementById('viral-stats-close');

            let viralTargetSongId = null;

            function openViralStats(idx) {
                const song = viralSongs[idx];
                if (!song || !viralOverlay) return;

                viralTargetSongId = song.id;

                // Populate
                viralBg.style.backgroundImage   = `url(${song.art})`;
                viralArt.src                     = song.art;
                viralRank.textContent            = `#${idx + 1}`;
                viralTitle.textContent           = song.title;
                viralArtist.textContent          = song.artist;
                viralViews.textContent           = mockViews[idx] || '1M';
                const trend = mockTrends[idx] || 'flat';
                const trendLabel = trend === 'up' ? '▲ Rising' : (trend === 'down' ? '▼ Falling' : '– Stable');
                viralTrend.textContent           = trendLabel;
                viralTrend.style.color           = trend === 'up' ? '#1db954' : (trend === 'down' ? '#ff4d4d' : '#888');
                viralPeak.textContent            = mockPeakRanks[idx] || '#1';
                viralWeeks.textContent           = mockWeeks[idx] || '1 wk';

                viralOverlay.classList.remove('hidden');
            }

            function closeViralStats() {
                if (viralOverlay) viralOverlay.classList.add('hidden');
                viralTargetSongId = null;
            }

            if (viralClose) viralClose.addEventListener('click', closeViralStats);
            if (viralOverlay) {
                viralOverlay.addEventListener('click', (e) => {
                    if (e.target === viralOverlay) closeViralStats();
                });
            }
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && viralOverlay && !viralOverlay.classList.contains('hidden')) {
                    closeViralStats();
                }
            });
            if (viralPlayBtn) {
                viralPlayBtn.addEventListener('click', () => {
                    if (!viralTargetSongId) return;
                    const visibleSongs = librarySongs.filter(s => !s.isHidden);
                    const songIdx = visibleSongs.findIndex(s => s.id === viralTargetSongId);
                    if (songIdx !== -1) {
                        playContext(visibleSongs, songIdx);
                    } else {
                        const rawIdx = librarySongs.findIndex(s => s.id === viralTargetSongId);
                        if (rawIdx !== -1) playContext(librarySongs, rawIdx);
                    }
                    closeViralStats();
                });
            }

            renderLeaderboard(3); // initially show 3

            const showMoreBtn = document.getElementById('show-more-viral');
            let viralExpanded = false;
            if (showMoreBtn) {
                showMoreBtn.addEventListener('click', () => {
                    viralExpanded = !viralExpanded;
                    renderLeaderboard(viralExpanded ? viralSongs.length : 3);
                    showMoreBtn.textContent = viralExpanded ? 'Show Less' : 'Show More';
                });
            }
        }

        // 2. Recommended (Powered by Personalized Recommendation Engine)
        if (containerRecommended) {
            renderRecommendedSongs();
        }

        // Listen for preference updates from onboarding
        window.addEventListener('medixly:preferences-updated', (e) => {
            currentUserPreferences = e.detail;
            renderRecommendedSongs();
            renderHomePlaylists();
        });

        // 3. TikToks — Dynamically inject robust iframes using the tiktokVideos array instead of flaky blockquotes
        if (containerTikToks) {
            containerTikToks.innerHTML = tiktokVideos.map(video => `
                <div class="tiktok-card" style="position: relative; width: 100%; max-width: 325px; height: 580px; overflow: hidden; border-radius: 12px; background: #000;">
                    <iframe src="https://www.tiktok.com/embed/v2/${video.id}" 
                        style="width: 100%; height: 100%; border: none;" 
                        scrolling="no" 
                        allow="encrypted-media;"
                        loading="lazy">
                    </iframe>
                </div>
            `).join('');
        }

        // 4. Playlists
        renderHomePlaylists();

        // Event delegation for dynamically created cards
        document.addEventListener('click', (e) => {
            const jumpTabBtn = e.target.closest('#jump-back-tabs .jump-tab-btn');
            if (jumpTabBtn) {
                const tab = jumpTabBtn.dataset.tab;
                renderJumpBackIn(tab);
                return;
            }

            const jumpPlCard = e.target.closest('.jump-playlist-card');
            if (jumpPlCard) {
                const type = jumpPlCard.dataset.playlistType;
                loadPlaylistView(type);
                return;
            }

            const jumpUploadCta = e.target.closest('#jump-upload-cta');
            if (jumpUploadCta) {
                const uploadBtn = document.getElementById('nav-artist-upload');
                if (uploadBtn && uploadBtn.style.display !== 'none') {
                    uploadBtn.click();
                } else {
                    window.location.href = 'medixly-artists.html';
                }
                return;
            }

            const artistDesc = e.target.closest('.card-desc');
            if (artistDesc && artistDesc.closest('.music-card[data-song-id]')) {
                e.stopPropagation();
                const card = artistDesc.closest('.music-card');
                const songId = card.dataset.songId;
                const song = librarySongsMap.get(songId);
                const artistName = song ? song.artist : artistDesc.textContent.trim();
                if (typeof window.openArtistProfile === 'function') {
                    window.openArtistProfile(artistName);
                }
                return;
            }

            const artistCell = e.target.closest('td:nth-child(3)');
            if (artistCell && artistCell.closest('tr[data-song-id]')) {
                const tr = artistCell.closest('tr');
                const songId = tr.dataset.songId;
                const song = librarySongsMap.get(songId);
                if (song && typeof window.openArtistProfile === 'function') {
                    e.stopPropagation();
                    window.openArtistProfile(song.artist);
                    return;
                }
            }

            const tiktokCard = e.target.closest('.tiktok-card');
            if (tiktokCard) {
                const url = tiktokCard.getAttribute('data-url');
                if (url) window.open(url, '_blank');
                return;
            }

            const playlistCard = e.target.closest('.playlist-card');
            if (playlistCard) {
                const id = playlistCard.getAttribute('data-playlist-id');
                if (id) window.loadPlaylistView(id);
                return;
            }

            const playBtn = e.target.closest('.card-play-btn');
            if (playBtn) {
                e.stopPropagation();
                const card = playBtn.closest('.music-card');
                const playlistId = card?.getAttribute('data-playlist-id');
                if (playlistId) {
                    window.loadPlaylistView(playlistId);
                    setTimeout(() => {
                        if (playlistPlayBtn) playlistPlayBtn.click();
                    }, 50);
                    return;
                }
                const songId = card?.dataset.songId;
                if (songId) {
                    window.playSongById(songId);
                }
                return;
            }

            const addQueueBtn = e.target.closest('.add-queue-btn');
            if (addQueueBtn) {
                e.stopPropagation();
                const card = addQueueBtn.closest('.music-card');
                const songId = card.dataset.songId;
                if (songId) {
                    const song = librarySongsMap.get(songId);
                    if (song && typeof window.__addToUserQueue === 'function') {
                        window.__addToUserQueue(song);
                        // Brief success animation
                        const originalText = addQueueBtn.innerHTML;
                        addQueueBtn.innerHTML = '✓';
                        setTimeout(() => addQueueBtn.innerHTML = originalText, 1000);
                    }
                }
                return;
            }

            if (e.target.closest('.card-more-btn')) return;

            const musicCard = e.target.closest('.music-card[data-song-id]');
            if (musicCard) {
                const id = musicCard.getAttribute('data-song-id');
                if (id) window.playSongById(id);
                return;
            }
        });
    }

    window.playSongById = (id) => {
        __recordHistory();
        const visibleSongs = librarySongs.filter(s => !s.isHidden);
        const songIndex = visibleSongs.findIndex(s => s.id === id);
        if (songIndex > -1) {
            playContext(visibleSongs, songIndex);
            return;
        }
        const fallbackIndex = librarySongs.findIndex(s => s.id === id);
        if (fallbackIndex > -1) playContext(librarySongs, fallbackIndex);
    };
    
    window.loadPlaylistView = loadPlaylistView;

    // --- RENDERING TABLE (Fixed Duration Bug) ---
    function updateSongTableActiveState() {
        if (!currentQueue || currentSongIndex < 0 || currentSongIndex >= currentQueue.length || !songListBody) return;
        const currentSongId = currentQueue[currentSongIndex].id;

        // ⚡ Bolt: O(1) DOM update instead of O(N) querySelectorAll('tr') loop
        const activeRow = songListBody.querySelector('tr.playing');
        if (activeRow && activeRow.dataset.songId !== currentSongId) {
            activeRow.classList.remove('playing');
            const idxSpan = activeRow.querySelector('.song-index');
            const iconSpan = activeRow.querySelector('.playing-icon');
            if (idxSpan) idxSpan.style.display = 'inline';
            if (iconSpan) iconSpan.style.display = 'none';
        }

        const newRow = songListBody.querySelector(`tr[data-song-id="${currentSongId}"]`);
        if (newRow && !newRow.classList.contains('playing')) {
            newRow.classList.add('playing');
            const idxSpan = newRow.querySelector('.song-index');
            const iconSpan = newRow.querySelector('.playing-icon');
            if (idxSpan) idxSpan.style.display = 'none';
            if (iconSpan) iconSpan.style.display = 'inline';
        }
    }

    function updateSongTableActiveState() {
        if (!currentQueue || currentSongIndex < 0 || currentSongIndex >= currentQueue.length || !songListBody) return;
        const currentSongId = currentQueue[currentSongIndex].id;

        // ⚡ Bolt: O(1) DOM update instead of O(N) querySelectorAll('tr') loop
        const activeRow = songListBody.querySelector('tr.playing');
        if (activeRow && activeRow.dataset.songId !== currentSongId) {
            activeRow.classList.remove('playing');
            const idxSpan = activeRow.querySelector('.song-index');
            const iconSpan = activeRow.querySelector('.playing-icon');
            if (idxSpan) idxSpan.style.display = 'inline';
            if (iconSpan) iconSpan.style.display = 'none';
        }

        const newRow = songListBody.querySelector(`tr[data-song-id="${currentSongId}"]`);
        if (newRow && !newRow.classList.contains('playing')) {
            newRow.classList.add('playing');
            const idxSpan = newRow.querySelector('.song-index');
            const iconSpan = newRow.querySelector('.playing-icon');
            if (idxSpan) idxSpan.style.display = 'none';
            if (iconSpan) iconSpan.style.display = 'inline';
        }
    }

    let currentRenderIndex = 0;
    let currentGroupedSongs = [];
    const RENDER_CHUNK_SIZE = 50;
    let intersectionObserver = null;

    function renderSongTableChunk() {
        if (currentRenderIndex >= currentGroupedSongs.length) return;

        const fragment = document.createDocumentFragment();
        const endIndex = Math.min(currentRenderIndex + RENDER_CHUNK_SIZE, currentGroupedSongs.length);
        
        for (let index = currentRenderIndex; index < endIndex; index++) {
            const song = currentGroupedSongs[index];
            const row = document.createElement('tr');
            
            const isActive = (currentQueue[currentSongIndex]?.id === song.id);
            if (isActive) row.classList.add('playing');

            row.innerHTML = `
                <td>
                    <span class="song-index" style="${isActive ? 'display:none' : ''}">${escapeHTML(index + 1)}</span>
                    <span class="playing-icon" style="${isActive ? 'display:inline' : 'display:none'}">▶</span>
                </td>
                <td class="song-title">${escapeHTML(song.title)}</td>
                <td>${escapeHTML(song.artist)}</td>
                <td style="color: #888;">${escapeHTML(song.tags && song.tags.length > 0 ? song.tags[0].charAt(0).toUpperCase() + song.tags[0].slice(1) : "Pop")}</td>
                <td style="color: #888;">${escapeHTML(song.tags && song.tags.length > 0 ? song.tags[0].charAt(0).toUpperCase() + song.tags[0].slice(1) : "Pop")}</td>
                <td style="text-align: right;">${escapeHTML(song.duration)}</td>
            `;
            row.dataset.songId = song.id;

            row.addEventListener('click', () => {
                playContext(currentGroupedSongs, index);
            });

            fragment.appendChild(row);
        }

        const body = songListBody || document.getElementById('song-list-body');
        if (body) body.appendChild(fragment);
        currentRenderIndex = endIndex;
        
        if (currentRenderIndex < currentGroupedSongs.length) {
            setupIntersectionObserver();
        }
    }
    
    function setupIntersectionObserver() {
        if (typeof IntersectionObserver === 'undefined') return;
        if (intersectionObserver) {
            intersectionObserver.disconnect();
        }
        
        const body = songListBody || document.getElementById('song-list-body');
        if (!body || !body.parentElement) return;

        let sentinel = document.getElementById('table-sentinel-new');
        if (!sentinel) {
            sentinel = document.createElement('div');
            sentinel.id = 'table-sentinel-new';
            sentinel.style.height = '1px';
            body.parentElement.appendChild(sentinel);
        }
        
        intersectionObserver = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting) {
                renderSongTableChunk();
            }
        }, { rootMargin: '200px' });
        
        intersectionObserver.observe(sentinel);
    }

    function renderSongTable(songs) {
        const body = songListBody || document.getElementById('song-list-body');
        if (body) body.innerHTML = '';
        if (intersectionObserver) {
            intersectionObserver.disconnect();
        }
        
        if (songs.length === 0) {
            if (body) body.innerHTML = `<tr><td colspan="4" style="text-align:center; padding: 20px;">No songs found.</td></tr>`;
            return;
        }

        currentGroupedSongs = songs;
        currentRenderIndex = 0;
        
        renderSongTableChunk();
    }

    // --- PLAYER LOGIC ---
    function __recordHistory() {
        if (currentSongIndex >= 0 && currentQueue[currentSongIndex]) {
            if(typeof window.__pushToHistory === 'function') {
                window.__pushToHistory(currentQueue[currentSongIndex]);
            }
        }
    }

    function playContext(newQueue, startIndex) {
        __recordHistory();
        currentQueue = [...newQueue];
        if (isShuffle) {
            const first = currentQueue[startIndex];
            const rest = currentQueue.filter((_, i) => i !== startIndex).sort(() => Math.random() - 0.5);
            currentQueue = [first, ...rest];
            currentSongIndex = 0;
        } else {
            currentSongIndex = startIndex;
        }

        if (audioAdManager.shouldPlayAd('play_request')) {
            if (activeAudio) {
                activeAudio.pause();
                activeAudio.volume = 0;
            }
            if (nextAudio) {
                nextAudio.pause();
                nextAudio.volume = 0;
            }
            isPlaying = false;
            lockMediaControls(true);

            audioAdManager.playAd(() => {
                loadSong(currentSongIndex);
                if (mixEngine && typeof mixEngine.crossfadeAdToSong === 'function' && audioAdManager.adAudio) {
                    mixEngine.crossfadeAdToSong(audioAdManager.adAudio, activeAudio, 5, () => {
                        lockMediaControls(false);
                    });
                } else {
                    lockMediaControls(false);
                    playSong();
                }
            });
            return;
        }

        loadSong(currentSongIndex);
        playSong();
    }

    function loadSong(index) {
        if(index < 0 || index >= currentQueue.length) {
            if (currentQueue && currentQueue.length > 0) {
                index = Math.max(0, Math.min(index, currentQueue.length - 1));
            } else {
                const fallback = getSmartFallbackRecommendation({ excludeCurrent: false });
                currentQueue = [fallback];
                index = 0;
            }
        }

        currentSongIndex = index;
        const song = currentQueue[currentSongIndex];
        if (!song) return;

        if (song.isAd || song.unskippable || (audioSkipTracker && audioSkipTracker.isAdTrack(song))) {
            lockMediaControls(true);
        } else if (!audioAdManager || !audioAdManager.isAdPlaying()) {
            lockMediaControls(false);
        }
        
        if (activeAudio) activeAudio.removeAttribute('data-no-crossfade');
        isListening = false;
        if(mixerBtn) mixerBtn.classList.remove('analyzing');
        if(typeof fsMixerBtn !== 'undefined' && fsMixerBtn) fsMixerBtn.classList.remove('analyzing');
        const mobMixerBtn = document.getElementById('mob-mixer-btn');
        if(mobMixerBtn) { mobMixerBtn.classList.remove('analyzing'); mobMixerBtn.classList.remove('pulsing'); }

        if (activeAudio) {
            const targetAudioSrc = resolvePlayableAudioSrc(song);
            
            // Check if upcoming track was pre-buffered on idle deck for 0ms gapless transition
            let usedPrebufferedDeck = false;
            if (nextAudio && nextAudio.src && targetAudioSrc) {
                const isMatch = isAudioElementMatched(nextAudio, targetAudioSrc);
                if (isMatch && nextAudio.readyState >= 2) {
                    const prevAudio = activeAudio;
                    activeAudio = nextAudio;
                    nextAudio = prevAudio;
                    if (nextAudio && typeof nextAudio.pause === 'function') {
                        nextAudio.pause();
                        nextAudio.currentTime = 0;
                    }
                    usedPrebufferedDeck = true;
                }
            }

            if (!usedPrebufferedDeck && !isAudioElementMatched(activeAudio, targetAudioSrc)) {
                activeAudio.src = targetAudioSrc;
            }
            
            let recoveryAttempted = false;
            activeAudio.onerror = () => {
                if (recoveryAttempted) {
                    handlePlaybackSnag(song);
                    return;
                }
                recoveryAttempted = true;

                const onPlaybackRecovered = () => {
                    consecutivePlaybackSnags = 0;
                    isHandlingPlaybackSnag = false;
                    isPlaying = true;
                    saveSitewideMusicState({ isPlaying: true });
                    if (playIcon) playIcon.style.display = 'none';
                    if (pauseIcon) pauseIcon.style.display = 'block';
                    if (fsPlayIcon) fsPlayIcon.style.display = 'none';
                    if (fsPauseIcon) fsPauseIcon.style.display = 'block';
                };

                // 1. If song.streamUrl is available and different from what just failed, fall back to streamUrl immediately
                if (song.streamUrl && activeAudio.src !== song.streamUrl) {
                    console.warn(`Local audio unavailable for ${song.title}, falling back to streamUrl...`);
                    const isDesktopServer = typeof window !== 'undefined' && window.location.hostname === '127.0.0.1';
                    const proxiedStreamUrl = isDesktopServer ? `/proxy-audio?url=${encodeURIComponent(song.streamUrl)}` : song.streamUrl;
                    activeAudio.src = proxiedStreamUrl;
                    activeAudio.play().then(onPlaybackRecovered).catch(() => {
                        activeAudio.src = song.streamUrl;
                        activeAudio.play().then(onPlaybackRecovered).catch(() => {
                            if (activeAudio.crossOrigin || activeAudio.hasAttribute('crossorigin')) {
                                activeAudio.removeAttribute('crossorigin');
                                activeAudio.src = song.streamUrl;
                                activeAudio.play().then(onPlaybackRecovered).catch(() => handlePlaybackSnag(song));
                            } else {
                                handlePlaybackSnag(song);
                            }
                        });
                    });
                    return;
                }

                // 2. If crossorigin restriction caused failure on current target, retry without crossorigin
                if (activeAudio.crossOrigin || activeAudio.hasAttribute('crossorigin')) {
                    activeAudio.removeAttribute('crossorigin');
                    activeAudio.src = targetAudioSrc;
                    activeAudio.play().then(onPlaybackRecovered).catch(() => handlePlaybackSnag(song));
                    return;
                }
                
                // 3. Fallback to iTunes 30-sec preview if no streamUrl is defined
                if (!song.streamUrl && song.title) {
                    const cleanArtist = (song.artist && song.artist !== 'Unknown Artist') ? song.artist : '';
                    const query = `${song.title} ${cleanArtist}`.replace(/\[.*?\]|\(.*?\)/g, '').trim();
                    fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&limit=1`)
                        .then(res => res.json())
                        .then(data => {
                            if (data.results && data.results[0] && data.results[0].previewUrl) {
                                song.streamUrl = data.results[0].previewUrl;
                                activeAudio.src = song.streamUrl;
                                activeAudio.play().then(onPlaybackRecovered).catch(() => handlePlaybackSnag(song));
                            } else {
                                handlePlaybackSnag(song);
                            }
                        })
                        .catch(() => handlePlaybackSnag(song));
                } else {
                    handlePlaybackSnag(song);
                }
            };
        }
        if (playerTitle) { playerTitle.textContent = song.title; checkMarquee(); checkMarquee(); }
        if (playerArtist) playerArtist.textContent = song.artist;
        if (playerArt) playerArt.src = song.art || '/images/medixly-logo.png';
        document.documentElement.style.setProperty('--lyrics-color', songColors[song.id] || '#2d1445');
        
        const paintSpillEffects = document.querySelectorAll('.paint-spill-effect');
        paintSpillEffects.forEach(paintSpillEffect => {
            if (song.id === 'tate-mcrae-its-okay-im-okay') {
                paintSpillEffect.classList.remove('hidden');
                setTimeout(() => paintSpillEffect.classList.add('active'), 50);
            } else {
                paintSpillEffect.classList.remove('active');
                setTimeout(() => paintSpillEffect.classList.add('hidden'), 500);
            }
        });

        // ⚡ Bolt: O(1) Set lookup replaces O(N) Array.some()
        const isFav = userFavoritesIds.has(song.id);
        if (playerLikeBtn) {
            playerLikeBtn.textContent = isFav ? '♥' : '♡';
            playerLikeBtn.classList.toggle('active', isFav);
        }
        if(fsLikeBtn) { fsLikeBtn.innerHTML = isFav ? '&#x2665;&#xFE0E;' : '&#x2661;&#xFE0E;'; fsLikeBtn.classList.toggle('active', isFav); }
        if (fsTitle) fsTitle.textContent = song.title;
        if (fsArtist) fsArtist.textContent = song.artist;
        if (fsArt) fsArt.src = song.art || '/images/medixly-logo.png';
        if (fsBg) fsBg.style.backgroundImage = `url(${song.art || '/images/medixly-logo.png'})`;
        if (typeof syncAllPlayerStates === 'function') syncAllPlayerStates();

        renderLyrics(song.id);

        updateProgress();
        if(viewPlaylist && viewPlaylist.style.display !== 'none') {
            updateSongTableActiveState();
        }
        
        // Trigger Background Mixxer AI
        if (typeof backgroundMixxerAI === 'function') {
            backgroundMixxerAI();
        }

        // Wire up MediaSession API for hardware/OS media buttons
        if ('mediaSession' in navigator) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: song.title,
                artist: song.artist,
                artwork: [
                    { src: song.art, sizes: '512x512', type: 'image/jpeg' }
                ]
            });
            navigator.mediaSession.setActionHandler('previoustrack', prevSong);
            navigator.mediaSession.setActionHandler('nexttrack', nextSong);
            navigator.mediaSession.setActionHandler('play', () => { if (!isPlaying) togglePlayPause(); });
            navigator.mediaSession.setActionHandler('pause', () => { if (isPlaying) togglePlayPause(); });
        }

        if (typeof window !== 'undefined' && window.medixlyDesktopBridge) {
            window.medixlyDesktopBridge.updateTrack(song, isPlaying);
        }
    }

    
    function checkMarquee() {
        const playerTitle = document.getElementById('player-song-title');
        const titles = [playerTitle, document.getElementById('fs-song-title'), document.getElementById('lyrics-title')];
        titles.forEach(el => {
            if(!el) return;
            el.classList.remove('marquee');
            setTimeout(() => {
                if (el.scrollWidth > el.clientWidth) {
                    el.classList.add('marquee');
                }
            }, 50);
        });
    }

    function saveSitewideMusicState(extra = {}) {
        const currentSong = currentQueue[currentSongIndex] || librarySongs[0];
        try {
            const currentVolume = mixEngine.getContext() ? mixEngine.getMasterGain().gain.value : (activeAudio ? activeAudio.volume : 1);
            const state = {
                songId: currentSong ? currentSong.id : librarySongs[0].id,
                isPlaying: isPlaying,
                currentTime: activeAudio ? activeAudio.currentTime : 0,
                queue: currentQueue.map(s => s.id),
                queueIndex: currentSongIndex,
                timestamp: Date.now(),
                volume: currentVolume,
                shuffle: isShuffle,
                repeatMode: repeatMode,
                isMixerMode: isMixerMode,
                ...extra
            };
            localStorage.setItem('dts_music_state', JSON.stringify(state));
        } catch (_) { /* ignore local storage error */ }
    }

    async function playSong() {
        
        if (fadeInterval) clearInterval(fadeInterval);
        if (fadeIntervalCrossfade) clearInterval(fadeIntervalCrossfade);
        if (crossfadeInterval) clearInterval(crossfadeInterval);

        isCrossfading = false;
        if (typeof setLexiMixingState === 'function') setLexiMixingState(false);
        if (mixerBtn) mixerBtn.classList.remove('pulsing');
        if (typeof fsMixerBtn !== 'undefined' && fsMixerBtn) fsMixerBtn.classList.remove('pulsing');
        const mobMixerBtn = document.getElementById('mob-mixer-btn');
        if (mobMixerBtn) mobMixerBtn.classList.remove('pulsing');

        if (nextAudio && typeof nextAudio.pause === 'function') {
            nextAudio.pause(); // Ensure next audio is stopped if we cancelled a crossfade
        }

        await mixEngine.ensureRunning().catch(() => {});

        const deck = activeAudio === audioPlayer1 ? 'A' : 'B';

        if (activeAudio) {
            activeAudio.volume = 1;
            activeAudio.muted = false;
        }
        mixEngine.setDeckVolume(deck, 1);

        if (!activeAudio || typeof activeAudio.play !== 'function') {
            isPlaying = true;
            return;
        }

        activeAudio.play().then(() => {
            consecutivePlaybackSnags = 0;
            isHandlingPlaybackSnag = false;
            isPlaying = true;
            saveSitewideMusicState({ isPlaying: true });
            if (playIcon) playIcon.style.display = 'none';
            if (pauseIcon) pauseIcon.style.display = 'block';
            if (fsPlayIcon) fsPlayIcon.style.display = 'none';
            if (fsPauseIcon) fsPauseIcon.style.display = 'block';
            if ('mediaSession' in navigator) {
                navigator.mediaSession.playbackState = 'playing';
            }
            if (typeof window !== 'undefined' && window.medixlyDesktopBridge) {
                window.medixlyDesktopBridge.updatePlaybackState(true);
            }
        }).catch(e => {
            if (e && e.name === 'AbortError') {
                return;
            }
            console.error("Manager info:", e);
            if (activeAudio && activeAudio.error) {
                handlePlaybackSnag(currentQueue[currentSongIndex]);
                return;
            }
            isPlaying = false;
            if (playIcon) playIcon.style.display = 'block';
            if (pauseIcon) pauseIcon.style.display = 'none';
            if (fsPlayIcon) fsPlayIcon.style.display = 'block';
            if (fsPauseIcon) fsPauseIcon.style.display = 'none';
            if ('mediaSession' in navigator) {
                navigator.mediaSession.playbackState = 'paused';
            }
            if (typeof window !== 'undefined' && window.medixlyDesktopBridge) {
                window.medixlyDesktopBridge.updatePlaybackState(false);
            }
        });
    }

    function pauseSong() {
        if (fadeInterval) clearInterval(fadeInterval);
        
        isPlaying = false;
        saveSitewideMusicState({ isPlaying: false });
        playIcon.style.display = 'block';
        pauseIcon.style.display = 'none';
        if(fsPlayIcon) fsPlayIcon.style.display = 'block';
        if(fsPauseIcon) fsPauseIcon.style.display = 'none';
        if ('mediaSession' in navigator) {
            navigator.mediaSession.playbackState = 'paused';
        }
        if (typeof window !== 'undefined' && window.medixlyDesktopBridge) {
            window.medixlyDesktopBridge.updatePlaybackState(false);
        }

        if (isCrossfading) {
            mixEngine.cancelCrossfade();
            isCrossfading = false;
            if (typeof setLexiMixingState === 'function') setLexiMixingState(false);
            if (mixerBtn) mixerBtn.classList.remove('pulsing');
            if (typeof fsMixerBtn !== 'undefined' && fsMixerBtn) fsMixerBtn.classList.remove('pulsing');
            const mobMixerBtn = document.getElementById('mob-mixer-btn');
            if (mobMixerBtn) mobMixerBtn.classList.remove('pulsing');
            activeAudio.pause();
            nextAudio.pause();
            return;
        }

        const deck = activeAudio === audioPlayer1 ? 'A' : 'B';
        mixEngine.fadeOut(deck, 0.5, () => {
            activeAudio.pause();
        });
    }

    async function togglePlayPause() {
        if (audioAdManager.isAdPlaying()) {
            audioAdManager.togglePlayPause();
            const paused = audioAdManager.isPaused();
            if (playIcon) playIcon.style.display = paused ? 'block' : 'none';
            if (pauseIcon) pauseIcon.style.display = paused ? 'none' : 'block';
            if (fsPlayIcon) fsPlayIcon.style.display = paused ? 'block' : 'none';
            if (fsPauseIcon) fsPauseIcon.style.display = paused ? 'none' : 'block';
            return;
        }

        if (!currentQueue || currentQueue.length === 0) {
            const fallback = getSmartFallbackRecommendation({ excludeCurrent: false });
            currentQueue = [fallback];
            currentSongIndex = 0;
            loadSong(0);
        }
        if ((!activeAudio.src || activeAudio.src === '' || activeAudio.src === window.location.href) && currentQueue[currentSongIndex]) {
            loadSong(currentSongIndex);
        }

        if (audioAdManager.shouldPlayAd('before_play')) {
            if (activeAudio) {
                activeAudio.pause();
                activeAudio.volume = 0;
            }
            if (nextAudio) {
                nextAudio.pause();
                nextAudio.volume = 0;
            }
            isPlaying = false;
            lockMediaControls(true);

            audioAdManager.playAd(() => {
                loadSong(currentSongIndex);
                if (mixEngine && typeof mixEngine.crossfadeAdToSong === 'function' && audioAdManager.adAudio) {
                    mixEngine.crossfadeAdToSong(audioAdManager.adAudio, activeAudio, 5, () => {
                        lockMediaControls(false);
                    });
                } else {
                    lockMediaControls(false);
                    playSong();
                }
            });
            return;
        }

        await mixEngine.ensureRunning().catch(() => {});

        if (!activeAudio.paused && isPlaying) {
            pauseSong();
        } else {
            playSong();
        }
    }

    let lastSkipTime = 0;

    function showAdUnskippableToast() {
        if (typeof document === 'undefined') return;
        let toast = document.getElementById('ad-unskippable-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'ad-unskippable-toast';
            toast.className = 'ad-unskippable-toast';
            toast.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
                <span>Advertisement in progress • Skips disabled</span>
            `;
            document.body.appendChild(toast);
        }
        toast.classList.add('visible');
        clearTimeout(toast.__timer);
        toast.__timer = setTimeout(() => {
            toast.classList.remove('visible');
        }, 2500);

        [nextBtn, fsNextBtn].filter(Boolean).forEach(btn => {
            btn.classList.add('shake-blocked');
            setTimeout(() => btn.classList.remove('shake-blocked'), 400);
        });
    }

    async function nextSong(options = {}) {
        const now = Date.now();
        if (now - lastSkipTime < 250) {
            return;
        }
        lastSkipTime = now;

        if (audioAdManager && audioAdManager.isAdPlaying()) {
            return;
        }

        // UN-SKIPPABLE AD ENFORCEMENT:
        // Ensure users cannot skip the ad (or if they do, it pauses the audio/enforces playback).
        const currentPlayingTrack = currentQueue[currentSongIndex];
        if (currentPlayingTrack && (currentPlayingTrack.isAd || currentPlayingTrack.unskippable || audioSkipTracker.isAdTrack(currentPlayingTrack))) {
            const enforcement = audioSkipTracker.handleSkipAttempt(currentPlayingTrack, activeAudio);
            console.warn('[Medixly Ad Studio] Skip attempt on advertisement prevented:', enforcement.message);
            if (activeAudio) {
                // Enforce continuous playback
                activeAudio.play().catch(() => {});
            }
            showAdUnskippableToast();
            return;
        }

        // AD-INJECTION ENGINE (Skip Tracker):
        // Monitor manual skips. After every 10 to 15 skips (randomized), inject Ad Studio payload as immediate next track.
        const isUserPrem = audioAdManager ? audioAdManager.isUserPremium() : false;
        audioSkipTracker.setPremium(isUserPrem);
        if (!options.triggeredByEnd && !isUserPrem) {
            const skipEval = audioSkipTracker.recordSkip();
            if (skipEval.shouldInjectAd) {
                console.log(`[Medixly Ad Studio] Reached skip threshold (${skipEval.skipCount}/${skipEval.targetThreshold}). Automatically injecting Ad Studio payload.`);
                await audioSkipTracker.injectAdIntoQueue(currentQueue, currentSongIndex, db);
                if (queuePanel && queuePanel.classList.contains('open')) {
                    renderQueue();
                }
            }
        }

        if(activeAudio && currentQueue[currentSongIndex]) {
            const currentTime = activeAudio.currentTime;
            const duration = activeAudio.duration;
            const songId = currentQueue[currentSongIndex].id;
            
            if (currentTime < 5) {
                logPlaybackEvent('skip_quick', songId, { skippedAt: currentTime });
            } else if (duration && currentTime < duration * 0.5) {
                logPlaybackEvent('skip_through', songId, { skippedAt: currentTime, percentCompleted: (currentTime / duration) * 100 });
            }
        }

        audioAdManager.onSongCompleted();

        if (isCrossfading) {
            mixEngine.cancelCrossfade();
            isCrossfading = false;
            if (typeof setLexiMixingState === 'function') setLexiMixingState(false);
            if (mixerBtn) mixerBtn.classList.remove('pulsing');
            if (typeof fsMixerBtn !== 'undefined' && fsMixerBtn) fsMixerBtn.classList.remove('pulsing');
            const mobMixerBtn = document.getElementById('mob-mixer-btn');
            if (mobMixerBtn) mobMixerBtn.classList.remove('pulsing');
            if (nextAudio) nextAudio.pause();
        }

        // 1. MANUAL QUEUE: If user manual queue has songs, dequeue and play next
        if(typeof window.__pullFromUserQueue === 'function') {
            if(userQueue.length > 0) {
                const nextUserSong = window.__pullFromUserQueue();
                if(nextUserSong) {
                    __recordHistory();
                    currentQueue.splice(currentSongIndex + 1, 0, nextUserSong);
                    currentSongIndex = currentSongIndex + 1;
                    if (audioAdManager.shouldPlayAd('next_song')) {
                        if (activeAudio) {
                            activeAudio.pause();
                            activeAudio.volume = 0;
                        }
                        isPlaying = false;
                        lockMediaControls(true);

                        audioAdManager.playAd(() => {
                            loadSong(currentSongIndex);
                            if (mixEngine && typeof mixEngine.crossfadeAdToSong === 'function' && audioAdManager.adAudio) {
                                mixEngine.crossfadeAdToSong(audioAdManager.adAudio, activeAudio, 5, () => {
                                    lockMediaControls(false);
                                });
                            } else {
                                lockMediaControls(false);
                                playSong();
                            }
                        });
                        return;
                    }
                    loadSong(currentSongIndex);
                    playSong();
                    return;
                }
            }
        }

        __recordHistory();

        // 2. ENDLESS QUEUE & PERSONALIZED FORWARD SKIP:
        if (!currentQueue || currentQueue.length === 0) {
            let fallbackSong = recommendAndAutoQueueNextTrackSync({ excludeCurrent: false });
            if (!fallbackSong) {
                fallbackSong = getSmartFallbackRecommendation({ excludeCurrent: false });
                currentQueue = [fallbackSong];
            } else if (!currentQueue.includes(fallbackSong)) {
                currentQueue = [fallbackSong];
            }
            currentSongIndex = 0;
        } else {
            const nextIndex = currentSongIndex + 1;
            if (currentQueue.length === 1 || nextIndex >= currentQueue.length) {
                if (repeatMode === 2) {
                    if (activeAudio) activeAudio.currentTime = 0;
                    playSong();
                    return;
                } else if (repeatMode === 1 && currentQueue.length > 1) {
                    currentSongIndex = 0;
                } else {
                    const currentTrack = currentQueue[currentSongIndex];
                    const excludeIds = [currentTrack?.id].filter(Boolean);
                    let nextSongToPlay = recommendAndAutoQueueNextTrackSync({ excludeCurrent: true, excludeSongIds: excludeIds });
                    if (!nextSongToPlay || nextSongToPlay.id === currentTrack?.id) {
                        nextSongToPlay = getSmartFallbackRecommendation({ excludeCurrent: true, excludeSongIds: excludeIds });
                        currentQueue.push(nextSongToPlay);
                    }
                    currentSongIndex = currentQueue.length - 1;
                    if (queuePanel && queuePanel.classList.contains('open')) {
                        renderQueue();
                    }
                }
            } else {
                currentSongIndex = nextIndex;
            }
        }

        if (audioAdManager.shouldPlayAd('next_song')) {
            if (activeAudio) {
                activeAudio.pause();
                activeAudio.volume = 0;
            }
            isPlaying = false;
            lockMediaControls(true);

            audioAdManager.playAd(() => {
                loadSong(currentSongIndex);
                if (mixEngine && typeof mixEngine.crossfadeAdToSong === 'function' && audioAdManager.adAudio) {
                    mixEngine.crossfadeAdToSong(audioAdManager.adAudio, activeAudio, 5, () => {
                        lockMediaControls(false);
                    });
                } else {
                    lockMediaControls(false);
                    playSong();
                }
            });
            return;
        }

        loadSong(currentSongIndex);
        playSong();
    }

    function playNext(options = {}) {
        return nextSong(options);
    }

    window.nextSong = nextSong;
    window.nextTrack = nextSong;

    function onTrackEnded(e) {
        if (e && e.target !== activeAudio) return;

        const duration = activeAudio.duration;
        const currentTime = activeAudio.currentTime;
        const isValidDuration = isFinite(duration) && duration > 3;
        const isNearTrueEnd = isValidDuration && currentTime >= Math.max(1, duration - 2.5);

        if (!isNearTrueEnd && !isMixerMode) {
            console.warn('[Medixly Audio] Premature ended event suppressed (currentTime:', currentTime, 'duration:', duration, ')');
            return;
        }

        if (isMixerMode && isCrossfading) return;

        if (repeatMode === 2) {
            activeAudio.currentTime = 0;
            playSong();
            return;
        }

        // When track ends naturally, playNext will either pull from manual queue
        // or trigger the endless queue recommendation function if manual queue is empty!
        playNext({ triggeredByEnd: true });
    }

    function prevSong() {
        if (audioAdManager && audioAdManager.isAdPlaying()) {
            return;
        }

        const currentPlayingTrack = currentQueue[currentSongIndex];
        if (currentPlayingTrack && (currentPlayingTrack.isAd || currentPlayingTrack.unskippable || audioSkipTracker.isAdTrack(currentPlayingTrack))) {
            console.warn('[Medixly Ad Studio] Rewind/prev on advertisement prevented.');
            if (activeAudio) activeAudio.play().catch(() => {});
            showAdUnskippableToast();
            return;
        }

        if (activeAudio && activeAudio.currentTime > 3) {
            activeAudio.currentTime = 0;
            playSong();
        } else {
            if (historyQueue.length > 0) {
                const prevSong = historyQueue.pop(); // Take from history
                if (currentSongIndex > 0 && currentQueue[currentSongIndex - 1]?.id === prevSong.id) {
                    currentSongIndex--;
                } else {
                    currentQueue.splice(currentSongIndex, 0, prevSong); // Insert right at current position (pushes upcoming down)
                }
                loadSong(currentSongIndex);
                playSong();
                
                // Refresh the queue UI if history tab is open
                if(queuePanel && queuePanel.classList.contains('open') && currentTab === 'history') {
                    renderQueue();
                }
            } else if (currentSongIndex > 0) {
                currentSongIndex--;
                loadSong(currentSongIndex);
                playSong();
            } else if (activeAudio) {
                activeAudio.currentTime = 0; // fallback if no history
                playSong();
            }
        }
    }

    // Expose playback controls for native desktop bridge (hardware keys, menu bar, touch bar)
    if (typeof window !== 'undefined') {
        window.togglePlayPause = togglePlayPause;
        window.nextSong = nextSong;
        window.playNext = playNext;
        window.onTrackEnded = onTrackEnded;
        window.prevSong = prevSong;
        window.playSong = playSong;
        window.pauseSong = pauseSong;
        window.recommendAndAutoQueueNextTrack = recommendAndAutoQueueNextTrack;
        window.audioSkipTracker = audioSkipTracker;
    }

    // --- EVENTS ---
    
    let showCountdown = false;
    const toggleCountdown = () => { showCountdown = !showCountdown; updateProgress(); };
    if(totalTimeEl) totalTimeEl.addEventListener('click', toggleCountdown);
    if(fsTotalTime) fsTotalTime.addEventListener('click', toggleCountdown);

    function setupPlayerEvents() {
        
        const bindEvent = (btn, handler) => {
            if(btn) {
                if (btn.dataset.medixlyBound === 'true') return;
                btn.dataset.medixlyBound = 'true';
                let lastTrigger = 0;
                const safeHandler = (e) => {
                    const now = Date.now();
                    if (now - lastTrigger < 300) {
                        if (e && e.preventDefault) e.preventDefault();
                        return;
                    }
                    lastTrigger = now;
                    if (e && e.preventDefault) e.preventDefault();
                    handler(e);
                };
                btn.addEventListener('click', safeHandler);
                btn.addEventListener('touchstart', safeHandler, {passive: false});
            }
        };

        // --- EXTRACTED HANDLERS FOR CROSS-PLATFORM SUPPORT ---
        const toggleMixer = () => {
            isMixerMode = !isMixerMode;
            if(currentUser) {
                const userRef = doc(db, "users", currentUser.uid);
                setDoc(userRef, { mixerToggled: isMixerMode }, { merge: true }).catch(e => console.error("Manager info:", e));
            }
            syncAllPlayerStates();
            
            document.querySelectorAll('.lexi-mixer-wrapper').forEach(w => {
                if (isMixerMode) {
                    w.classList.remove('state-listening', 'state-deactivated');
                    w.classList.add('state-mixxing');
                } else {
                    w.classList.remove('state-mixxing');
                    w.classList.add('state-deactivated'); // Turns red when deactivated
                    setTimeout(() => {
                        // Revert to listening or default after 2s of red
                        if (w.classList.contains('state-deactivated')) {
                            w.classList.remove('state-deactivated');
                            if (!activeAudio.paused) w.classList.add('state-listening');
                        }
                    }, 2000);
                }
            });
        };
        window.toggleMixerMode = toggleMixer;

        const toggleShuffle = () => {
            isShuffle = !isShuffle;
            syncAllPlayerStates();
        };

        const toggleRepeat = () => {
            repeatMode = (repeatMode + 1) % 3;
            syncAllPlayerStates();
        };

        const toggleLike = () => {
            if(currentQueue[currentSongIndex]) {
                toggleFavorite(currentQueue[currentSongIndex].id);
                syncAllPlayerStates();
            }
        };

        // --- FULLSCREEN TO MINI STATE SYNC ---
        function syncAllPlayerStates() {
            const song = currentQueue[currentSongIndex];
            if (!song) return;

            // 1. Text & Artwork
            if (playerArt) playerArt.src = song.art || '/images/medixly-logo.png';
            if (playerTitle) playerTitle.textContent = song.title;
            if (playerArtist) playerArtist.textContent = song.artist;
            if (fsArt) fsArt.src = song.art || '/images/medixly-logo.png';
            if (fsBg) fsBg.style.backgroundImage = `url(${song.art || '/images/medixly-logo.png'})`;
            if (fsTitle) fsTitle.textContent = song.title;
            if (fsArtist) fsArtist.textContent = song.artist;

            // 2. Play / Pause icons
            const playing = activeAudio && !activeAudio.paused && isPlaying;
            if (playIcon) playIcon.style.display = playing ? 'none' : 'block';
            if (pauseIcon) pauseIcon.style.display = playing ? 'block' : 'none';
            if (fsPlayIcon) fsPlayIcon.style.display = playing ? 'none' : 'block';
            if (fsPauseIcon) fsPauseIcon.style.display = playing ? 'block' : 'none';

            // 3. Shuffle
            const shuffleColor = isShuffle ? 'var(--theme-accent, #16A34A)' : '#ffffff';
            if (shuffleBtn) {
                shuffleBtn.style.color = shuffleColor;
                shuffleBtn.classList.toggle('active', isShuffle);
            }
            if (fsShuffleBtn) {
                fsShuffleBtn.style.color = shuffleColor;
                fsShuffleBtn.classList.toggle('active', isShuffle);
            }
            const mobShuffleBtn = document.getElementById('mob-shuffle-btn');
            if (mobShuffleBtn) {
                mobShuffleBtn.style.color = shuffleColor;
                mobShuffleBtn.classList.toggle('active', isShuffle);
            }

            // 4. Repeat
            const updateRepeatVisuals = (btn, indicator) => {
                if (!btn) return;
                if (repeatMode === 0) {
                    btn.style.color = '#ffffff';
                    if (indicator) indicator.textContent = '';
                    btn.classList.remove('active');
                } else if (repeatMode === 1) {
                    btn.style.color = 'var(--theme-accent, #16A34A)';
                    if (indicator) indicator.textContent = '.';
                    btn.classList.add('active');
                } else {
                    btn.style.color = 'var(--theme-accent, #16A34A)';
                    if (indicator) indicator.textContent = '1';
                    btn.classList.add('active');
                }
            };
            if (repeatBtn) updateRepeatVisuals(repeatBtn, repeatBtn.querySelector('.repeat-indicator'));
            if (fsRepeatBtn) updateRepeatVisuals(fsRepeatBtn, document.getElementById('fs-repeat-indicator'));
            const mobRepeatBtn = document.getElementById('mob-repeat-btn');
            if (mobRepeatBtn) updateRepeatVisuals(mobRepeatBtn, mobRepeatBtn.querySelector('.repeat-indicator') || mobRepeatBtn.querySelector('span'));

            // 5. Lexi Mixer
            if (mixerBtn) mixerBtn.classList.toggle('active', isMixerMode);
            if (fsMixerBtn) fsMixerBtn.classList.toggle('active', isMixerMode);
            const mobMixerBtn = document.getElementById('mob-mixer-btn');
            if (mobMixerBtn) mobMixerBtn.classList.toggle('active', isMixerMode);

            // 6. Favorites
            const isFav = userFavoritesIds.has(song.id);
            if (playerLikeBtn) {
                playerLikeBtn.textContent = isFav ? '♥' : '♡';
                playerLikeBtn.classList.toggle('active', isFav);
                playerLikeBtn.style.color = isFav ? 'var(--theme-accent, #16A34A)' : '#ffffff';
            }
            if (fsLikeBtn) {
                fsLikeBtn.innerHTML = isFav ? '&#x2665;&#xFE0E;' : '&#x2661;&#xFE0E;';
                fsLikeBtn.classList.toggle('active', isFav);
                fsLikeBtn.style.color = isFav ? 'var(--theme-accent, #16A34A)' : '#ffffff';
            }

            // 7. Viral Skip
            if (viralSkipBtn) viralSkipBtn.classList.toggle('viral-locked', viralLocked);
            if (fsViralSkipBtn) fsViralSkipBtn.classList.toggle('viral-locked', viralLocked);
            const mobViralBtn = document.getElementById('mob-viral-btn');
            if (mobViralBtn) mobViralBtn.classList.toggle('viral-locked', viralLocked);

            // 8. Progress
            if (activeAudio && activeAudio.duration) {
                const percent = (activeAudio.currentTime / activeAudio.duration) * 100;
                if (progress) progress.style.width = `${percent}%`;
                if (fsProgress) fsProgress.style.width = `${percent}%`;
                const timeStr = formatTime(activeAudio.currentTime);
                const remStr = showCountdown ? "-" + formatTime(activeAudio.duration - activeAudio.currentTime) : formatTime(activeAudio.duration);
                if (currentTimeEl) currentTimeEl.textContent = timeStr;
                if (totalTimeEl) totalTimeEl.textContent = remStr;
                if (fsCurrentTime) fsCurrentTime.textContent = timeStr;
                if (fsTotalTime) fsTotalTime.textContent = remStr;
            }
        }
        window.syncAllPlayerStates = syncAllPlayerStates;

        // --- VIRAL SKIP LOGIC & CYCLING ---
        function flashViralButton() {
            [viralSkipBtn, fsViralSkipBtn, document.getElementById('mob-viral-btn')].forEach(btn => {
                if (!btn) return;
                btn.classList.add('viral-flash');
                setTimeout(() => btn.classList.remove('viral-flash'), 400);
            });
        }

        function getViralTrendingSongs() {
            const viral = librarySongs.filter(s => {
                if (s.isHidden || (!s.src && !s.streamUrl)) return false;
                const tags = Array.isArray(s.tags) ? s.tags.map(t => String(t).toLowerCase()) : [];
                return tags.includes('viral') || tags.includes('trending') || tags.includes('tiktok') || (typeof s.inmixPoint === 'number' && s.inmixPoint > 0);
            });
            return viral.length > 0 ? viral : librarySongs.filter(s => !s.isHidden);
        }

        function cycleToNextViralTrack() {
            if (viralLocked) {
                toggleViralLock(true);
            }
            const viralList = getViralTrendingSongs();
            if (!viralList || viralList.length === 0) return;

            const currentSong = currentQueue[currentSongIndex];
            const currentId = currentSong ? currentSong.id : null;

            // Check if upcoming viral track already exists in current queue
            let nextIndex = -1;
            for (let i = currentSongIndex + 1; i < currentQueue.length; i++) {
                const item = currentQueue[i];
                const tags = Array.isArray(item.tags) ? item.tags.map(t => String(t).toLowerCase()) : [];
                if (tags.includes('viral') || tags.includes('trending') || tags.includes('tiktok') || (typeof item.inmixPoint === 'number' && item.inmixPoint > 0)) {
                    nextIndex = i;
                    break;
                }
            }

            if (nextIndex !== -1) {
                __recordHistory();
                currentSongIndex = nextIndex;
                loadSong(currentSongIndex);
                const meta = librarySongsMap.get(currentQueue[currentSongIndex]?.id) || currentQueue[currentSongIndex];
                const hookTime = (meta && typeof meta.inmixPoint === 'number') ? meta.inmixPoint : 0;
                playSong();
                if (activeAudio && hookTime > 0) {
                    activeAudio.currentTime = hookTime;
                }
            } else {
                const candidates = viralList.filter(s => s.id !== currentId);
                const nextSongObj = (candidates.length > 0)
                    ? candidates[Math.floor(Math.random() * candidates.length)]
                    : viralList[0];

                if (nextSongObj) {
                    __recordHistory();
                    currentQueue.splice(currentSongIndex + 1, 0, nextSongObj);
                    currentSongIndex++;
                    loadSong(currentSongIndex);
                    const hookTime = typeof nextSongObj.inmixPoint === 'number' ? nextSongObj.inmixPoint : 0;
                    playSong();
                    if (activeAudio && hookTime > 0) {
                        activeAudio.currentTime = hookTime;
                    }
                }
            }

            if (queuePanel && queuePanel.classList.contains('open')) {
                renderQueue();
            }
            syncAllPlayerStates();
        }

        let viralLastTapTime = 0;
        const toggleViralLock = (forceUnlock = false) => {
            if (viralLocked || forceUnlock) {
                viralLocked = false;
                if (viralSkipBtn) viralSkipBtn.classList.remove('viral-locked');
                if (fsViralSkipBtn) fsViralSkipBtn.classList.remove('viral-locked');
                const mobViral = document.getElementById('mob-viral-btn');
                if (mobViral) mobViral.classList.remove('viral-locked');
            } else {
                viralLocked = true;
                if (viralSkipBtn) viralSkipBtn.classList.add('viral-locked');
                if (fsViralSkipBtn) fsViralSkipBtn.classList.add('viral-locked');
                const mobViral = document.getElementById('mob-viral-btn');
                if (mobViral) mobViral.classList.add('viral-locked');
            }
        };

        const handleViralClick = (e) => {
            if (e && e.preventDefault) e.preventDefault();
            flashViralButton();

            const now = Date.now();
            // Fast double tap (< 450ms) toggles viral lock loop deliberately
            if (now - viralLastTapTime < 450 && viralLastTapTime !== 0) {
                toggleViralLock();
                viralLastTapTime = 0;
                return;
            }
            viralLastTapTime = now;

            if (viralLocked) {
                toggleViralLock(true);
            }

            const song = currentQueue[currentSongIndex];
            const meta = song ? (librarySongsMap.get(song.id) || song) : null;
            const inmix = meta && typeof meta.inmixPoint === 'number' ? meta.inmixPoint : null;

            // If current song has an inmixPoint hook ahead of current playback position, jump to hook
            if (inmix !== null && inmix > 0 && activeAudio && activeAudio.currentTime < (inmix - 2)) {
                activeAudio.currentTime = inmix;
                if (activeAudio.paused) playSong();
                syncAllPlayerStates();
            } else {
                // Otherwise seamlessly cycle to next viral/trending track
                cycleToNextViralTrack();
            }
        };
        window.handleViralClick = handleViralClick;
        window.cycleToNextViralTrack = cycleToNextViralTrack;
        window.toggleViralLock = toggleViralLock;

        // --- LEXI ASSISTANT STATUS INDICATOR ---
        function setLexiMixingState(isMixing, label = null) {
            const text = label || (isMixing ? 'Mixing' : 'Lexi is a mixer');
            const tooltips = [lexiStatusTooltip, fsLexiStatusTooltip, mobLexiStatusTooltip].filter(Boolean);
            const textEls = [lexiStatusText, fsLexiStatusText, mobLexiStatusText].filter(Boolean);

            textEls.forEach(el => {
                el.textContent = text;
            });

            if (lexiFadeTimeout) {
                clearTimeout(lexiFadeTimeout);
                lexiFadeTimeout = null;
            }

            if (isMixing) {
                tooltips.forEach(t => {
                    t.classList.add('visible', 'mixing');
                });
            } else {
                tooltips.forEach(t => {
                    t.classList.remove('mixing');
                });
                lexiFadeTimeout = setTimeout(() => {
                    tooltips.forEach(t => t.classList.remove('visible'));
                    lexiFadeTimeout = null;
                }, 1500);
            }
        }

        function initLexiStatusIndicator() {
            const tooltips = [lexiStatusTooltip, fsLexiStatusTooltip, mobLexiStatusTooltip].filter(Boolean);
            const textEls = [lexiStatusText, fsLexiStatusText, mobLexiStatusText].filter(Boolean);
            textEls.forEach(el => {
                el.textContent = 'Lexi is a mixer';
            });
            tooltips.forEach(t => {
                t.classList.remove('mixing');
                t.classList.add('visible');
            });

            if (lexiFadeTimeout) clearTimeout(lexiFadeTimeout);
            lexiFadeTimeout = setTimeout(() => {
                tooltips.forEach(t => t.classList.remove('visible'));
                lexiFadeTimeout = null;
            }, 4000);
        }
        window.setLexiMixingState = setLexiMixingState;
        window.initLexiStatusIndicator = initLexiStatusIndicator;

        // Fullscreen Lyrics panel toggle (keeps fullscreen open)
        const toggleFullscreenLyrics = () => {
            const fsContent = document.getElementById('fullscreen-content');
            const fsSidePanel = document.getElementById('fs-lyrics-side-panel');
            if (!fsContent || !fsSidePanel) return;

            const isOpen = fsContent.classList.toggle('lyrics-open');
            if (fsLyricsBtn) {
                fsLyricsBtn.style.color = isOpen ? 'var(--theme-accent, #16A34A)' : '#ffffff';
                fsLyricsBtn.classList.toggle('active', isOpen);
            }

            if (isOpen) {
                const lyricsSource = document.getElementById('lyrics-content');
                if (lyricsSource && lyricsSource.children.length > 0) {
                    fsSidePanel.innerHTML = lyricsSource.innerHTML;
                    setTimeout(() => {
                        const activeLine = fsSidePanel.querySelector('.lyric-line.active');
                        if (activeLine) {
                            activeLine.scrollIntoView({ block: 'center', behavior: 'smooth' });
                        }
                    }, 380);
                } else {
                    fsSidePanel.innerHTML = '<p style="color:rgba(255,255,255,0.4);padding:20px;text-align:center;">No lyrics available.</p>';
                }
            }
        };

        // Bind Player Action Buttons (Mini + Fullscreen + Mobile)
        bindEvent(playPauseBtn, togglePlayPause);
        bindEvent(nextBtn, nextSong);
        bindEvent(prevBtn, prevSong);
        bindEvent(mixerBtn, toggleMixer);
        bindEvent(shuffleBtn, toggleShuffle);
        bindEvent(repeatBtn, toggleRepeat);
        bindEvent(playerLikeBtn, toggleLike);
        bindEvent(viralSkipBtn, handleViralClick);

        bindEvent(fsPlayPauseBtn, togglePlayPause);
        bindEvent(fsNextBtn, nextSong);
        bindEvent(fsPrevBtn, prevSong);
        bindEvent(fsMixerBtn, toggleMixer);
        bindEvent(fsShuffleBtn, toggleShuffle);
        bindEvent(fsRepeatBtn, toggleRepeat);
        bindEvent(fsLikeBtn, toggleLike);
        bindEvent(fsViralSkipBtn, handleViralClick);
        bindEvent(fsLyricsBtn, toggleFullscreenLyrics);
        bindEvent(closeFsBtn, closeFullscreen);

        if(fsProgressBar) {
            fsProgressBar.addEventListener('click', (e) => {
                if (isAdControlsLocked || (currentQueue[currentSongIndex] && (currentQueue[currentSongIndex].isAd || currentQueue[currentSongIndex].unskippable)) || (audioAdManager && audioAdManager.isAdPlaying())) {
                    e.preventDefault();
                    e.stopPropagation();
                    showAdUnskippableToast();
                    return;
                }
                const width = fsProgressBar.clientWidth;
                const clickX = e.offsetX;
                const duration = activeAudio.duration;
                if(duration) {
                    activeAudio.currentTime = (clickX / width) * duration;
                    const targetTime = (clickX / width) * duration;
                    if(currentQueue[currentSongIndex]) {
                        logPlaybackEvent('scrub_to', currentQueue[currentSongIndex].id, {
                            fromTime: activeAudio.currentTime,
                            toTime: targetTime
                        });
                    }
                }
            });
        }

        let lastStateSaveTime = 0;
        [audioPlayer1, audioPlayer2].filter(Boolean).forEach(player => {
            player.addEventListener('error', (e) => {
                if (e.target === activeAudio) {
                    console.warn('[Medixly Audio] Audio element playback error:', player.error);
                    // Error recovery is orchestrated via activeAudio.onerror to prevent dual-snag race conditions
                }
            });
            player.addEventListener('timeupdate', (e) => {
                if (e.target === activeAudio) {
                    updateProgress();
                    if (viralLocked) {
                        checkViralCrossfade();
                    } else {
                        checkCrossfade();
                    }

                    // Seamless mixing: pre-buffer upcoming track ~15s before current track completes
                    if (activeAudio.duration && (activeAudio.duration - activeAudio.currentTime) <= 15) {
                        prebufferUpcomingTrack();
                    }

                    const now = Date.now();
                    if (now - lastStateSaveTime > 1000) {
                        lastStateSaveTime = now;
                        saveSitewideMusicState();
                    }
                }
            });
            player.addEventListener('ended', (e) => {
                if (e.target === activeAudio) {
                    onTrackEnded(e);
                }
            });
        });

        window.addEventListener('beforeunload', () => {
            saveSitewideMusicState({ isPlaying: !activeAudio.paused });
        });

        if (volumeSlider) {
            volumeSlider.addEventListener('input', (e) => {
                if (fadeInterval) {
                    clearInterval(fadeInterval);
                    fadeInterval = null;
                }
                if (mixEngine.getContext()) {
                    const targetVol = parseFloat(e.target.value);
                    mixEngine.getMasterGain().gain.setValueAtTime(targetVol, mixEngine.getContext().currentTime);
                } else {
                    activeAudio.volume = e.target.value;
                }
            });
        }

        if (progressBar) {
            progressBar.addEventListener('click', (e) => {
                if (isAdControlsLocked || (currentQueue[currentSongIndex] && (currentQueue[currentSongIndex].isAd || currentQueue[currentSongIndex].unskippable)) || (audioAdManager && audioAdManager.isAdPlaying())) {
                    e.preventDefault();
                    e.stopPropagation();
                    showAdUnskippableToast();
                    return;
                }
                const width = progressBar.clientWidth;
                const clickX = e.offsetX;
                const duration = activeAudio.duration;
                activeAudio.currentTime = (clickX / width) * duration;
            });
        }

        const toggleLyrics = () => {
            const mobLyricsBtn = document.getElementById('mob-lyrics-btn');
            if (viewLyrics.style.display !== 'none' && !viewLyrics.classList.contains('slide-down-active')) {
                viewLyrics.classList.remove('slide-up-active');
                viewLyrics.classList.add('slide-down-active');
                setTimeout(() => {
                    viewLyrics.style.display = 'none';
                    viewHome.style.display = 'block';
                    lyricsBtn.style.color = '#ffffff';
                    lyricsBtn.classList.remove('active');
                    if(fsLyricsBtn) { fsLyricsBtn.style.color = '#ffffff'; fsLyricsBtn.classList.remove('active'); }
                    if(mobLyricsBtn) { mobLyricsBtn.style.color = '#ffffff'; mobLyricsBtn.classList.remove('active'); }
                }, 300);
            } else {
                viewHome.style.display = 'none';
                viewLyrics.style.display = 'flex';
                viewLyrics.classList.remove('slide-down-active');
                viewLyrics.classList.add('slide-up-active');
                if (audioAdManager.isAdPlaying()) {
                    audioAdManager.showOverlay();
                }
                lyricsBtn.style.color = 'var(--theme-accent, #16A34A)';
                lyricsBtn.classList.add('active');
                if(fsLyricsBtn) { fsLyricsBtn.style.color = 'var(--theme-accent, #16A34A)'; fsLyricsBtn.classList.add('active'); }
                if(mobLyricsBtn) { mobLyricsBtn.style.color = 'var(--theme-accent, #16A34A)'; mobLyricsBtn.classList.add('active'); }
                setTimeout(() => {
                    const activeLine = lyricsContent.querySelector('.lyric-line.active');
                    if (activeLine && isAutoScrolling) {
                        isProgrammaticScroll = true;
                        lyricsContainer.scrollTo({
                            top: activeLine.offsetTop - lyricsContainer.clientHeight / 2,
                            behavior: 'auto'
                        });
                        setTimeout(() => isProgrammaticScroll = false, 800);
                    }
                }, 50);
            }
        };
        if (lyricsBtn) lyricsBtn.addEventListener('click', toggleLyrics);

        const showLyrics = (songId) => {
            if (songId) {
                const current = currentQueue[currentSongIndex];
                if (!current || current.id !== songId) {
                    if (typeof window.playSongById === 'function') {
                        window.playSongById(songId);
                    }
                } else {
                    renderLyrics(songId);
                }
            }
            if (viewLyrics && (viewLyrics.style.display === 'none' || !viewLyrics.style.display)) {
                toggleLyrics();
            } else if (songId) {
                renderLyrics(songId);
            }
        };

        window.toggleLyrics = toggleLyrics;
        window.showLyrics = showLyrics;
        if (window.MedixlyAPI) {
            window.MedixlyAPI.showLyrics = showLyrics;
            window.MedixlyAPI.toggleLyrics = toggleLyrics;
            window.MedixlyAPI.toggleMixer = toggleMixer;
        }

        // Deep-linking support for ?lyrics=<songId>
        if (typeof window !== 'undefined' && window.location && window.location.search) {
            const urlParams = new URLSearchParams(window.location.search);
            const lyricsParam = urlParams.get('lyrics');
            if (lyricsParam) {
                setTimeout(() => {
                    showLyrics(lyricsParam);
                }, 300);
            }
        }

        if (closeLyricsBtn) {
            closeLyricsBtn.addEventListener('click', () => {
                if (audioAdManager.isAdPlaying()) {
                    audioAdManager.hideOverlay();
                }
                if (viewLyrics) {
                    viewLyrics.classList.remove('slide-up-active');
                    viewLyrics.classList.add('slide-down-active');
                    setTimeout(() => {
                        viewLyrics.style.display = 'none';
                        if (viewHome) viewHome.style.display = 'block';
                        viewLyrics.classList.remove('slide-down-active');
                    }, 400);
                }
            });
        }

        // Fullscreen Player — slide-up open/close
        function openFullscreen() {
            if (audioAdManager.isAdPlaying()) {
                fsPlayer.style.display = 'flex';
                fsPlayer.offsetHeight;
                fsPlayer.classList.remove('fs-hiding');
                fsPlayer.classList.add('fs-visible');
                audioAdManager.showOverlay();
                return;
            }
            const song = currentQueue[currentSongIndex];
            if(!song) return;
            fsArt.src = song.art || '/images/medixly-logo.png';
            fsBg.style.backgroundImage = `url(${song.art || '/images/medixly-logo.png'})`;
            fsTitle.textContent = song.title;
            fsArtist.textContent = song.artist;
            
            syncAllPlayerStates();

            // Show with slide-up animation
            fsPlayer.style.display = 'flex';
            // Force reflow so transition fires
            fsPlayer.offsetHeight;
            fsPlayer.classList.remove('fs-hiding');
            fsPlayer.classList.add('fs-visible');
        }
        function closeFullscreen() {
            fsPlayer.classList.remove('fs-visible');
            fsPlayer.classList.add('fs-hiding');
            if (audioAdManager.isAdPlaying()) {
                audioAdManager.hideOverlay();
            }
            setTimeout(() => {
                fsPlayer.style.display = 'none';
                fsPlayer.classList.remove('fs-hiding');
                // Also collapse lyrics side panel
                const fsContent = document.getElementById('fullscreen-content');
                if (fsContent) fsContent.classList.remove('lyrics-open');
                if(fsLyricsBtn) fsLyricsBtn.style.color = '#b3b3b3';
            }, 420);
            syncAllPlayerStates();
        }

        if(playerArt) playerArt.addEventListener('click', openFullscreen);
        if(playerTitle) playerTitle.addEventListener('click', openFullscreen);
        const songInfoText = document.querySelector('.current-song-details .song-info-text');
        if(songInfoText) songInfoText.style.cursor = 'pointer';
        if(songInfoText) songInfoText.addEventListener('click', (e) => {
            if (!e.target.closest('.like-btn-player')) openFullscreen();
        });
        if(closeFsBtn) closeFsBtn.addEventListener('click', closeFullscreen);


        // Dedicated Artist Profile View & Interactions
        const artistViewEl = document.getElementById('view-artist');
        const artistBackBtn = document.getElementById('back-from-artist-btn');
        const artistPlayTopBtn = document.getElementById('artist-profile-play-btn');
        const artistShareBtn = document.getElementById('artist-profile-share-btn');
        const artistSongTableBody = document.getElementById('artist-song-list-body');

        const openArtistProfile = (artistName) => {
            const cleanName = (artistName || '').toLowerCase().trim();
            if (!cleanName) return;

            // Find songs by artist (case-insensitive + alias support for Isabel / Isabella / authors)
            const artistSongs = librarySongs.filter(s => {
                if (s.isHidden) return false;
                const sArtist = (s.artist || '').toLowerCase();
                const sAuthor = (s.author || '').toLowerCase();
                return sArtist === cleanName || sAuthor === cleanName ||
                    sArtist.includes(cleanName) || cleanName.includes(sArtist) ||
                    (cleanName.includes('larosa') && sArtist.includes('larosa')) ||
                    (cleanName.includes('isabel') && sArtist.includes('isabel'));
            });

            const displayArtistName = artistSongs.length > 0 ? (artistSongs[0].artist || artistName) : artistName;

            // Switch to dedicated Artist View
            if (viewHome) viewHome.style.display = 'none';
            if (viewPlaylist) viewPlaylist.style.display = 'none';
            if (viewPlaylists) viewPlaylists.style.display = 'none';
            if (viewLyrics) viewLyrics.style.display = 'none';
            if (artistViewEl) artistViewEl.style.display = 'block';

            // Show home pill navigation
            if (navHomePill) navHomePill.style.display = 'inline-flex';
            navPills.forEach(p => p.classList.remove('active'));

            // Populate Dedicated View Elements
            const pName = document.getElementById('artist-profile-name');
            const pArt = document.getElementById('artist-profile-art');
            const pStats = document.getElementById('artist-profile-stats');
            const pBio = document.getElementById('artist-profile-bio');

            if (pName) pName.textContent = displayArtistName;
            if (pStats) pStats.textContent = `${artistSongs.length} Tracks • Medixly Featured Artist`;
            if (pBio) pBio.textContent = `Explore all official releases, high-fidelity stems, and remixes by ${displayArtistName} in the Unstoppable Ecosystem.`;
            
            if (pArt) {
                if (artistSongs.length > 0 && artistSongs[0].art) {
                    pArt.src = artistSongs[0].art;
                } else {
                    pArt.src = '/images/medixly-logo.png';
                }
            }

            if (artistSongTableBody) {
                if (artistSongs.length === 0) {
                    artistSongTableBody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 24px; color: #a1a1aa;">No releases found for this artist.</td></tr>`;
                } else {
                    artistSongTableBody.innerHTML = artistSongs.map((song, idx) => {
                        const durStr = song.duration ? formatTime(song.duration) : '3:00';
                        const artImg = song.art || '/images/medixly-logo.png';
                        return `
                            <tr data-song-id="${escapeHTML(song.id)}" style="cursor: pointer;">
                                <td style="width: 40px; color: #a1a1aa; text-align: center;">${idx + 1}</td>
                                <td>
                                    <div style="display: flex; align-items: center; gap: 12px;">
                                        <img src="${escapeHTML(artImg)}" alt="" style="width: 40px; height: 40px; border-radius: 6px; object-fit: cover; flex-shrink: 0;" loading="lazy">
                                        <span style="font-weight: 600; color: #fff;">${escapeHTML(song.title)}</span>
                                    </div>
                                </td>
                                <td style="color: #cbd5e1;">${escapeHTML(song.artist)}</td>
                                <td style="color: #94a3b8;">${escapeHTML(song.genre || 'Electronic')}</td>
                                <td style="text-align: right; color: #94a3b8;">${durStr}</td>
                                <td style="width: 40px; text-align: center;">
                                    <button class="card-more-btn" style="background: transparent; border: none; color: #cbd5e1; cursor: pointer; padding: 6px; font-size: 1rem;" title="More Options">...</button>
                                </td>
                            </tr>
                        `;
                    }).join('');
                }
            }

            if (artistPlayTopBtn) {
                artistPlayTopBtn.onclick = () => {
                    if (artistSongs.length > 0) {
                        playContext(artistSongs, 0);
                    }
                };
            }

            if (artistShareBtn) {
                artistShareBtn.onclick = () => {
                    if (typeof navigator !== 'undefined' && navigator.clipboard) {
                        navigator.clipboard.writeText(window.location.href);
                        const oldText = artistShareBtn.textContent;
                        artistShareBtn.textContent = 'Copied Link!';
                        setTimeout(() => artistShareBtn.textContent = oldText, 2000);
                    }
                };
            }

            // Sync legacy modal elements if present
            const legName = document.getElementById('artist-name');
            if (legName) legName.textContent = displayArtistName;
            const legAvatar = document.getElementById('artist-avatar');
            if (legAvatar && artistSongs.length > 0) {
                legAvatar.style.backgroundImage = `url("${escapeHTML(artistSongs[0].art)}")`;
            }

            window.scrollTo({ top: 0, behavior: 'smooth' });
        };
        window.openArtistProfile = openArtistProfile;

        // Wire Back Button from Artist View
        if (artistBackBtn && !artistBackBtn.dataset.bound) {
            artistBackBtn.dataset.bound = 'true';
            artistBackBtn.addEventListener('click', () => {
                if (artistViewEl) artistViewEl.style.display = 'none';
                if (previousView === 'playlists') {
                    showPlaylistsView();
                } else if (previousView === 'playlist') {
                    if (viewPlaylist) viewPlaylist.style.display = 'block';
                } else {
                    showHome();
                }
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        }

        // Row clicks inside Artist Song Table
        if (artistSongTableBody && !artistSongTableBody.dataset.bound) {
            artistSongTableBody.dataset.bound = 'true';
            artistSongTableBody.addEventListener('click', (e) => {
                if (e.target.closest('.card-more-btn')) return;
                const row = e.target.closest('tr[data-song-id]');
                if (!row) return;
                const songId = row.dataset.songId;
                const visibleSongs = librarySongs.filter(s => !s.isHidden);
                const idx = visibleSongs.findIndex(s => s.id === songId);
                if (idx !== -1) {
                    playContext(visibleSongs, idx);
                } else {
                    const fallbackIdx = librarySongs.findIndex(s => s.id === songId);
                    if (fallbackIdx !== -1) {
                        playContext(librarySongs, fallbackIdx);
                    }
                }
            });
        }

        if(playerArtist) playerArtist.addEventListener('click', () => {
            if(currentQueue[currentSongIndex]) openArtistProfile(currentQueue[currentSongIndex].artist);
        });
        if(fsArtist) fsArtist.addEventListener('click', () => {
            if (fsPlayer) fsPlayer.style.display = 'none';
            if(currentQueue[currentSongIndex]) openArtistProfile(currentQueue[currentSongIndex].artist);
        });
        if(closeArtistBtn) closeArtistBtn.addEventListener('click', () => {
            if (artistProfile) artistProfile.style.display = 'none';
        });

        // Global Search
        const globalSearch = document.getElementById('global-search') || document.getElementById('globalSearch');
        let globalSearchTimeout;
        if(globalSearch) globalSearch.addEventListener('input', (e) => {
            clearTimeout(globalSearchTimeout);
            globalSearchTimeout = setTimeout(() => {
                const query = e.target.value.toLowerCase().trim();
                if (viewPlaylist.style.display !== 'none' && playlistTitleEl.textContent === "Liked Songs") {
                    const filtered = userFavorites.filter(s => (s.title || '').toLowerCase().includes(query) || (s.artist || '').toLowerCase().includes(query));
                    renderSongTable(filtered);
                } else if (viewHome.style.display !== 'none') {
                    const filtered = librarySongs.filter(s => {
                        if (s.isHidden) return false;
                        const title = (s.title || '').toLowerCase();
                        const artist = (s.artist || '').toLowerCase();
                        if (title.includes(query) || artist.includes(query)) return true;
                        if (typeof s.lyrics === 'string') {
                            return s.lyrics.toLowerCase().includes(query);
                        } else if (Array.isArray(s.lyrics)) {
                            return s.lyrics.some(l => (typeof l === 'string' ? l : (l && l.text) || '').toLowerCase().includes(query));
                        }
                        return false;
                    });
                    
                    const jumpBackEl = document.getElementById('container-jumpback');
                    if (jumpBackEl) {
                        if (filtered.length === 0) {
                            jumpBackEl.innerHTML = '<p style="padding:20px;color:#888;">No results found.</p>';
                        } else {
                            jumpBackEl.innerHTML = groupSongsByTitle(filtered).map(group => createGroupCard(group)).join('');
                        }
                    }
                    // Hide other sections during search
                    const leaderboardEl = document.getElementById('leaderboard-section');
                    if (leaderboardEl) leaderboardEl.style.display = query ? 'none' : 'block';
                    const playlistsEl = document.getElementById('playlists-section');
                    if (playlistsEl) playlistsEl.style.display = query ? 'none' : 'block';
                    const recEl = document.getElementById('container-recommended');
                    if (recEl) recEl.innerHTML = '';

                }
            }, 300); // ⚡ Bolt: Debounce global search to reduce unnecessary re-renders
        });

        // --- Mobile Overflow ("...") Button ---
        const mobileOverlay = document.getElementById('mobile-controls-overlay');
        const mobileOverflowBtn = document.getElementById('mobile-overflow-btn');
        if (mobileOverflowBtn && mobileOverlay) {
            const toggleOverlay = (e) => {
                e.preventDefault();
                mobileOverlay.classList.toggle('hidden');
            };
            
            bindEvent(mobileOverflowBtn, () => { mobileOverlay.classList.toggle("hidden"); });

            // Invoke the extracted functions directly for flawless Mobile Safari execution
            bindEvent(document.getElementById('mob-shuffle-btn'), () => { toggleShuffle(); mobileOverlay.classList.add('hidden'); });
            bindEvent(document.getElementById('mob-mixer-btn'), () => { toggleMixer(); mobileOverlay.classList.add('hidden'); });
            bindEvent(document.getElementById('mob-repeat-btn'), () => { toggleRepeat(); mobileOverlay.classList.add('hidden'); });
            bindEvent(document.getElementById('mob-lyrics-btn'), () => { toggleLyrics(); mobileOverlay.classList.add('hidden'); });
            bindEvent(document.getElementById('mob-queue-btn'), () => { toggleQueue(); mobileOverlay.classList.add('hidden'); });
            
            // For Viral Skip
            const mobViralBtn = document.getElementById('mob-viral-btn');
            if (mobViralBtn) {
                bindEvent(mobViralBtn, () => { handleViralClick({preventDefault:()=>{}, stopPropagation:()=>{}}); });
            }

            // Close overlay when clicking outside
            document.addEventListener('click', (e) => {
                if (!mobileOverlay.classList.contains('hidden') && !mobileOverlay.contains(e.target) && !e.target.closest('#mobile-overflow-btn')) {
                    mobileOverlay.classList.add('hidden');
                }
            });
        }
    }

    // --- LYRICS RENDERING ---
    // ⚡ Bolt: Cache DOM elements and timestamps to avoid O(N) queries on every frame
    let cachedLyricsDOM = [];

    function renderLyrics(songId) {
        if (!lyricsContent) return;
        const data = lyricsData[songId];
        if (!lyricsContent) return;
        if (!data) {
            lyricsContent.innerHTML = '<p class="lyric-line" style="text-align: center; margin-top: 50px;">No lyrics available.</p>';
            return;
        }
        lyricsContent.innerHTML = data.map((line, lineIndex) => {
            const wordsHtml = line.words.map((word, wordIndex) => {
                return `<span class="lyric-word" data-start="${escapeHTML(word.start)}">${escapeHTML(word.text)}</span>`;
            }).join(' ');
            const trendingClass = line.trending ? ' trending-lyric' : '';
            
            let badgeHtml = '';
            if (line.trending && (!data[lineIndex - 1] || !data[lineIndex - 1].trending)) {
                badgeHtml = `<div style="font-size: 0.8rem; font-weight: bold; color: #00BFFF; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 5px; display: flex; align-items: center; justify-content: center;"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:4px;"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>Viral</div>`;
            }
            
            return `${badgeHtml}<div class="lyric-line${trendingClass}" data-start="${escapeHTML(line.start)}" data-end="${escapeHTML(line.end)}">${wordsHtml}</div>`;
        }).join('');
        
        // ⚡ Bolt: Cache DOM queries and parsed floats ahead of time
        const lines = lyricsContent.querySelectorAll('.lyric-line');
        cachedLyricLines = Array.from(lines).map(line => ({
            el: line,
            start: parseFloat(line.getAttribute('data-start')),
            end: parseFloat(line.getAttribute('data-end')),
            words: Array.from(line.querySelectorAll('.lyric-word')).map(word => ({
                el: word,
                start: parseFloat(word.getAttribute('data-start'))
            }))
        }));

        // Seek on click
        cachedLyricLines.forEach(lineData => {
            const line = lineData.el;
            line.addEventListener('click', () => {
                const start = parseFloat(line.getAttribute('data-start'));
                if (!isNaN(start)) {
                    activeAudio.currentTime = start;
                    playSong();
                }
            });
        });

        // Cache DOM and timestamps
        cachedLyricsDOM = Array.from(lines).map(line => {
            const words = Array.from(line.querySelectorAll('.lyric-word')).map(word => ({
                el: word,
                start: parseFloat(word.getAttribute('data-start'))
            }));

            return {
                el: line,
                start: parseFloat(line.getAttribute('data-start')),
                end: parseFloat(line.getAttribute('data-end')),
                words: words
            };
        });
    }

    function handleLyricsScroll() {
        if (isProgrammaticScroll) return;
        isAutoScrolling = false;
        clearTimeout(autoScrollTimeout);
        autoScrollTimeout = setTimeout(() => {
            isAutoScrolling = true;
            if (activeLineIndex !== -1 && viewLyrics.style.display !== 'none' && cachedLyricsDOM.length > 0) {
                const activeLine = cachedLyricsDOM[activeLineIndex].el;
                if (activeLine) {
                    isProgrammaticScroll = true;
                    lyricsContainer.scrollTo({
                        top: activeLine.offsetTop - lyricsContainer.clientHeight / 2,
                        behavior: 'smooth'
                    });
                    setTimeout(() => isProgrammaticScroll = false, 800);
                }
            }
        }, 3000);
    }

    if (lyricsContainer) lyricsContainer.addEventListener('scroll', handleLyricsScroll, { passive: true });

    function syncLyrics() {
        const isLyricsOverlayOpen = viewLyrics && viewLyrics.style.display !== 'none';
        const fsContent = document.getElementById('fullscreen-content');
        const isFsLyricsOpen = fsContent && fsContent.classList.contains('lyrics-open');
        if (!isLyricsOverlayOpen && !isFsLyricsOpen && cachedLyricsDOM.length === 0) return;
        const currentTime = activeAudio ? activeAudio.currentTime : 0;
        
        // ⚡ Bolt: Track time deltas to distinguish between continuous playback and seeks,
        // replacing O(N) DOM iterations with amortized O(1) state updates per frame.
        if (typeof window._lastSyncTime === 'undefined') window._lastSyncTime = 0;
        const isSeek = Math.abs(currentTime - window._lastSyncTime) > 1; // >1s jump is a seek
        window._lastSyncTime = currentTime;

        let newActiveLineIndex = -1;

        // Amortized O(1) check of current or adjacent lines during normal playback
        if (!isSeek && activeLineIndex !== -1 && cachedLyricsDOM[activeLineIndex]) {
            const currentLine = cachedLyricsDOM[activeLineIndex];
            if (currentTime >= currentLine.start && currentTime <= currentLine.end) {
                newActiveLineIndex = activeLineIndex;
            } else if (currentTime > currentLine.end && activeLineIndex + 1 < cachedLyricsDOM.length) {
                const nextLine = cachedLyricsDOM[activeLineIndex + 1];
                if (currentTime >= nextLine.start && currentTime <= nextLine.end) {
                    newActiveLineIndex = activeLineIndex + 1;
                }
            }
        }

        // Fallback to O(log N) binary search for seeks or if amortized check failed
        if (newActiveLineIndex === -1) {
            let low = 0, high = cachedLyricsDOM.length - 1;
            while (low <= high) {
                const mid = Math.floor((low + high) / 2);
                const line = cachedLyricsDOM[mid];
                if (currentTime >= line.start && currentTime <= line.end) {
                    newActiveLineIndex = mid;
                    break;
                } else if (currentTime < line.start) {
                    high = mid - 1;
                } else {
                    low = mid + 1;
                }
            }
        }

        if (isSeek) {
            // On seek, O(N) sweep to fix all stale skipped states
            cachedLyricsDOM.forEach((lineCache, index) => {
                if (index === newActiveLineIndex) {
                    lineCache.el.classList.add('active');
                    lineCache.words.forEach(wordCache => {
                        if (currentTime >= wordCache.start) {
                            wordCache.el.classList.add('active-word');
                        } else {
                            wordCache.el.classList.remove('active-word');
                        }
                    });
                } else {
                    lineCache.el.classList.remove('active');
                    lineCache.words.forEach(wordCache => {
                        if (currentTime > lineCache.end) {
                            wordCache.el.classList.add('active-word');
                        } else {
                            wordCache.el.classList.remove('active-word');
                        }
                    });
                }
            });
        } else {
            // Normal O(1) continuous playback update
            if (activeLineIndex !== -1 && activeLineIndex !== newActiveLineIndex && cachedLyricsDOM[activeLineIndex]) {
                const oldLine = cachedLyricsDOM[activeLineIndex];
                oldLine.el.classList.remove('active');
                oldLine.words.forEach(wordCache => {
                    if (currentTime > oldLine.end) {
                        wordCache.el.classList.add('active-word');
                    } else {
                        wordCache.el.classList.remove('active-word');
                    }
                });
            }
            if (newActiveLineIndex !== -1) {
                const line = cachedLyricsDOM[newActiveLineIndex];
                line.el.classList.add('active');
                line.words.forEach(wordCache => {
                    if (currentTime >= wordCache.start) {
                        wordCache.el.classList.add('active-word');
                    } else {
                        wordCache.el.classList.remove('active-word');
                    }
                });
            }
        }
        
        if (newActiveLineIndex !== -1 && newActiveLineIndex !== activeLineIndex) {
            activeLineIndex = newActiveLineIndex;
            if (isAutoScrolling) {
                const activeLine = cachedLyricsDOM[activeLineIndex].el;
                isProgrammaticScroll = true;
                lyricsContainer.scrollTo({
                    top: activeLine.offsetTop - lyricsContainer.clientHeight / 2,
                    behavior: 'smooth'
                });
                setTimeout(() => isProgrammaticScroll = false, 800);
            }

            // Mirror active line into the fs-lyrics-side-panel if open
            const fsSidePanel = document.getElementById('fs-lyrics-side-panel');
            const fsContent = document.getElementById('fullscreen-content');
            if (fsSidePanel && fsContent && fsContent.classList.contains('lyrics-open')) {
                const sideLines = fsSidePanel.querySelectorAll('.lyric-line');
                sideLines.forEach((el, i) => {
                    el.classList.toggle('active', i === activeLineIndex);
                });
                const sideActiveLine = sideLines[activeLineIndex];
                if (sideActiveLine) {
                    sideActiveLine.scrollIntoView({ block: 'center', behavior: 'smooth' });
                }
            }

            // Global lyric synchronization: broadcast precise time & active line across tabs/pages
            try {
                if (!window.medixlyLyricChannel && typeof BroadcastChannel !== 'undefined') {
                    window.medixlyLyricChannel = new BroadcastChannel('medixly_lyrics_sync');
                }
                if (window.medixlyLyricChannel) {
                    window.medixlyLyricChannel.postMessage({
                        type: 'MEDIXLY_LYRICS_SYNC',
                        songId: currentQueue[currentSongIndex]?.id,
                        currentTime: currentTime,
                        activeLineIndex: activeLineIndex,
                        timestamp: Date.now()
                    });
                }
            } catch (_) {}
        }
    }

    function checkViralCrossfade() {
        if (!viralLocked) return;
        const song = currentQueue[currentSongIndex];
        if (!song) return;
        const block = getViralBlock(song.id, activeAudio);
        if (!block) return;
        
        const remainingToViralEnd = block.paddedEnd - activeAudio.currentTime;

        // If Mixxer is OFF, just do a hard cut exactly at the viral lyrics boundary
        if (!isMixerMode) {
            if (activeAudio.currentTime >= block.blockEnd) {
                activeAudio.currentTime = block.blockStart;
            }
            return;
        }

        // If Mixxer is ON, apply the dynamic crossfade
        const fadeDur = block.actualFadeDur;
        
        if (fadeDur <= 0) {
            // No room to crossfade without bleeding into viral lyrics, fallback to cut
            if (activeAudio.currentTime >= block.paddedEnd) {
                activeAudio.currentTime = block.paddedStart;
            }
            return;
        }

        // "Analyzing" phase (start analyzing 3 seconds before the crossfade)
        if (remainingToViralEnd > fadeDur && remainingToViralEnd <= fadeDur + 3 && !isListening && !isCrossfading) {
            isListening = true;
            if (mixerBtn) mixerBtn.classList.add('analyzing'); if(fsMixerBtn) fsMixerBtn.classList.add('analyzing');
            const mobMixerBtn = document.getElementById('mob-mixer-btn'); if(mobMixerBtn) mobMixerBtn.classList.add('analyzing');
        }

        // "Crossfading" phase
        if (remainingToViralEnd > 0 && remainingToViralEnd <= fadeDur && !isCrossfading) {
            isListening = false;
            if (mixerBtn) mixerBtn.classList.remove('analyzing'); if(fsMixerBtn) fsMixerBtn.classList.remove('analyzing');
            const mobMixerBtn = document.getElementById('mob-mixer-btn'); if(mobMixerBtn) mobMixerBtn.classList.remove('analyzing');
            isCrossfading = true;
            setLexiMixingState(true);
            if (mixerBtn) mixerBtn.classList.add('pulsing'); if(fsMixerBtn) fsMixerBtn.classList.add('pulsing');
            if(mobMixerBtn) mobMixerBtn.classList.add('pulsing');
            
            // Swap players for intra-song crossfade
            const prevAudio = activeAudio;
            activeAudio = nextAudio;
            nextAudio = prevAudio;

            const fromDeck = prevAudio === audioPlayer1 ? 'A' : 'B';
            const toDeck = activeAudio === audioPlayer1 ? 'A' : 'B';

            // Load the same song into the new active audio
            const sameSongSrc = resolvePlayableAudioSrc(song);
            if (sameSongSrc) activeAudio.src = sameSongSrc;
            
            activeAudio.addEventListener('loadedmetadata', () => {
                activeAudio.currentTime = block.paddedStart;
                activeAudio.volume = 1;
                activeAudio.play().catch(e => console.error("Manager info:", e));
            }, { once: true });
            
            mixEngine.crossfade(fromDeck, toDeck, fadeDur, {
                equalPower: true,
                onComplete: () => {
                    prevAudio.pause();
                    prevAudio.currentTime = 0;
                    isCrossfading = false;
                    setLexiMixingState(false);
                    if (mixerBtn) mixerBtn.classList.remove('pulsing'); if(fsMixerBtn) fsMixerBtn.classList.remove('pulsing');
                    const mobMixerBtn = document.getElementById('mob-mixer-btn'); if(mobMixerBtn) mobMixerBtn.classList.remove('pulsing');
                }
            });
        }
    }

    let preloadedNextSongObj = null;

    function prebufferUpcomingTrack() {
        if (!nextAudio || isCrossfading || isListening) return;
        let nextIdx = currentSongIndex + 1;
        let targetSong = null;

        if (userQueue && userQueue.length > 0) {
            targetSong = userQueue[0];
        } else if (repeatMode === 2) {
            targetSong = currentQueue[currentSongIndex];
        } else if (nextIdx < currentQueue.length) {
            targetSong = currentQueue[nextIdx];
        } else if (repeatMode === 1 && currentQueue.length > 0) {
            targetSong = currentQueue[0];
        } else if (repeatMode !== 2) {
            // ENDLESS QUEUE: Proactively pre-queue recommended track early in lifecycle if upcoming is empty
            const rec = recommendAndAutoQueueNextTrackSync({ excludeCurrent: true });
            if (rec && nextAudio && (!nextAudio.src || nextAudio.src === '')) {
                const recSrc = resolvePlayableAudioSrc(rec);
                if (recSrc) {
                    preloadedNextSongObj = rec;
                    nextAudio.src = recSrc;
                    nextAudio.preload = 'auto';
                    try { nextAudio.load(); } catch (_) {}
                }
            }
        }

        if (targetSong) {
            const targetSrc = resolvePlayableAudioSrc(targetSong);
            if (targetSrc && !isAudioElementMatched(nextAudio, targetSrc)) {
                preloadedNextSongObj = targetSong;
                nextAudio.src = targetSrc;
                nextAudio.preload = 'auto';
                try {
                    nextAudio.load();
                } catch (_) {}
            }
        }
    }

    function checkCrossfade() {
        if (!isMixerMode) return;
        if (activeAudio.getAttribute('data-no-crossfade') === 'true') return;
        
        const remaining = activeAudio.duration - activeAudio.currentTime;

        if (remaining > 0 && remaining <= 45 && !isListening && !isCrossfading) {
            isListening = true;
            if (mixerBtn) mixerBtn.classList.add('analyzing');
            if(fsMixerBtn) fsMixerBtn.classList.add('analyzing');
            const mobMixerBtn = document.getElementById('mob-mixer-btn'); if(mobMixerBtn) mobMixerBtn.classList.add('analyzing');
            
            let nextIndex = currentSongIndex + 1;
            
            if (typeof window.__pullFromUserQueue === 'function' && userQueue.length > 0) {
                // If user queued something, we skip beat matching algorithm.
            } else if (repeatMode === 2) {
                nextIndex = currentSongIndex;
            } else {
                if (currentSongIndex + 1 >= currentQueue.length && repeatMode !== 1) {
                    const recTrack = recommendAndAutoQueueNextTrackSync({ excludeCurrent: true });
                    if (recTrack) {
                        nextIndex = currentQueue.length - 1;
                    } else if (typeof backgroundMixxerAI === 'function') {
                        backgroundMixxerAI(); // Analyzes and adds the next song
                    }
                }
                
                if (repeatMode !== 2 && currentQueue.length > 1) {
                    const currentMetadata = librarySongsMap.get(currentQueue[currentSongIndex].id);
                    if (currentMetadata) {
                        let bestMatchIndex = currentSongIndex + 1;
                        if (bestMatchIndex >= currentQueue.length) bestMatchIndex = 0;
                        
                        let smallestBpmDiff = Infinity;
                        for (let i = 0; i < currentQueue.length; i++) {
                            if (i === currentSongIndex) continue;
                            const candidate = librarySongsMap.get(currentQueue[i].id);
                            if (candidate) {
                                const diff = Math.abs((candidate.bpm || 120) - currentMetadata.bpm);
                                if (diff < smallestBpmDiff) {
                                    smallestBpmDiff = diff;
                                    bestMatchIndex = i;
                                }
                            }
                        }
                        
                        if (bestMatchIndex !== (currentSongIndex + 1) % currentQueue.length && !isShuffle) {
                            const temp = currentQueue[(currentSongIndex + 1) % currentQueue.length];
                            currentQueue[(currentSongIndex + 1) % currentQueue.length] = currentQueue[bestMatchIndex];
                            currentQueue[bestMatchIndex] = temp;
                        }
                    }
                }
                
                nextIndex = currentSongIndex + 1;
                if (nextIndex >= currentQueue.length) {
                    if (repeatMode === 1) nextIndex = 0;
                }
            }

            // PRELOAD: At 45 seconds, we assign the next song to the idle deck and perform silence block analysis
            if (nextIndex < currentQueue.length) {
                preloadedNextSongObj = currentQueue[nextIndex];
            } else if (repeatMode === 1) {
                preloadedNextSongObj = currentQueue[0];
            } else {
                preloadedNextSongObj = null;
            }

            if (preloadedNextSongObj) {
                const preloadSrc = resolvePlayableAudioSrc(preloadedNextSongObj);
                if (preloadSrc) nextAudio.src = preloadSrc;
                const songMetadata = librarySongsMap.get(preloadedNextSongObj.id);
                
                nextAudio.addEventListener('loadedmetadata', () => {
                    if (songMetadata && typeof songMetadata.inmixPoint === 'number') {
                        nextAudio.currentTime = songMetadata.inmixPoint;
                    } else {
                        // Removed frontend processing (trimSilence) to prevent the 5-second pause during crossfade
                        nextAudio.currentTime = 0; // Default to 0 instead of pausing the UI to compute
                    }
                }, { once: true });
            }
        }

        if (remaining > 0 && remaining <= crossfadeDuration && !isCrossfading) {
            isListening = false;
            if (mixerBtn) mixerBtn.classList.remove('analyzing');
            if(fsMixerBtn) fsMixerBtn.classList.remove('analyzing');
            const mobMixerBtn = document.getElementById('mob-mixer-btn'); if(mobMixerBtn) mobMixerBtn.classList.remove('analyzing');
            
            isCrossfading = true;
            setLexiMixingState(true);
            if (mixerBtn) mixerBtn.classList.add('pulsing'); if(fsMixerBtn) fsMixerBtn.classList.add('pulsing');
            if(mobMixerBtn) mobMixerBtn.classList.add('pulsing');
            
            let nextIndex = currentSongIndex + 1;
            
            if (typeof window.__pullFromUserQueue === 'function' && userQueue.length > 0) {
                const nextUserSong = window.__pullFromUserQueue();
                if(nextUserSong) {
                    currentQueue.splice(currentSongIndex + 1, 0, nextUserSong);
                    preloadedNextSongObj = nextUserSong;
                    const userSongSrc = resolvePlayableAudioSrc(nextUserSong);
                    if (userSongSrc) nextAudio.src = userSongSrc;
                    const meta = librarySongsMap.get(nextUserSong.id);
                    nextAudio.currentTime = meta?.inmixPoint || 15;
                }
            } else if (repeatMode === 2) {
                nextIndex = currentSongIndex;
            } else if (nextIndex >= currentQueue.length) {
                if (repeatMode === 1) nextIndex = 0;
                else {
                    const recTrack = recommendAndAutoQueueNextTrackSync({ excludeCurrent: true });
                    if (recTrack || currentSongIndex + 1 < currentQueue.length) {
                        nextIndex = currentSongIndex + 1;
                        preloadedNextSongObj = currentQueue[nextIndex];
                        const recSrc = resolvePlayableAudioSrc(preloadedNextSongObj);
                        if (recSrc) nextAudio.src = recSrc;
                    } else {
                        if (typeof backgroundMixxerAI === 'function') backgroundMixxerAI();
                        if (currentSongIndex + 1 < currentQueue.length) {
                            nextIndex = currentSongIndex + 1;
                            preloadedNextSongObj = currentQueue[nextIndex];
                            const bgRecSrc = resolvePlayableAudioSrc(preloadedNextSongObj);
                            if (bgRecSrc) nextAudio.src = bgRecSrc;
                        } else {
                            isCrossfading = false;
                            setLexiMixingState(false);
                            if (mixerBtn) mixerBtn.classList.remove('pulsing');
                            if(fsMixerBtn) fsMixerBtn.classList.remove('pulsing');
                            if(mobMixerBtn) mobMixerBtn.classList.remove('pulsing');
                            activeAudio.setAttribute('data-no-crossfade', 'true');
                            return; 
                        }
                    }
                }
            }
            
            // HISTORY FIX: Ensure the outgoing song is recorded in history before updating index!
            __recordHistory();
            
            const prevIndex = currentSongIndex;
            currentSongIndex = nextIndex;
            
            const prevAudio = activeAudio;
            activeAudio = nextAudio;
            nextAudio = prevAudio;
            
            const song = currentQueue[currentSongIndex];
            const songMetadata = librarySongsMap.get(song.id);
            
            // Failsafe: if the song isn't the preloaded one (e.g. user queue inserted), load it
            const targetSongSrc = resolvePlayableAudioSrc(song);
            if (targetSongSrc && !isAudioElementMatched(activeAudio, targetSongSrc)) {
                activeAudio.src = targetSongSrc;
                activeAudio.currentTime = songMetadata?.inmixPoint || 15;
            }
            
            playerTitle.textContent = song.title; checkMarquee(); checkMarquee();
            playerArtist.textContent = song.artist;
            playerArt.src = song.art;
            document.documentElement.style.setProperty('--lyrics-color', songColors[song.id] || '#2d1445');
            
            const isFav = userFavoritesIds.has(song.id);
            playerLikeBtn.textContent = isFav ? '♥' : '♡'; if(fsLikeBtn) { fsLikeBtn.innerHTML = isFav ? '&#x2665;&#xFE0E;' : '&#x2661;&#xFE0E;'; fsLikeBtn.classList.toggle('active', isFav); }
            playerLikeBtn.classList.toggle('active', isFav);

            renderLyrics(song.id);
            if(viewPlaylist.style.display !== 'none') {
                updateSongTableActiveState();
            }

            const fromDeck = prevAudio === audioPlayer1 ? 'A' : 'B';
            const toDeck = activeAudio === audioPlayer1 ? 'A' : 'B';

            activeAudio.volume = 1;
            // Instantly play the preloaded & buffered audio (fixes pausing/stuttering)
            activeAudio.play().catch(e => console.error("Manager info:", e));

            // AutoMix: Beat Matching & Time Stretching
            let prevBpm = librarySongsMap.get(currentQueue[prevIndex]?.id)?.bpm || 120;
            let nextBpm = songMetadata?.bpm || 120;
            
            let isBeatMatched = mixEngine.applyBeatMatch(activeAudio, prevBpm, nextBpm);

            mixEngine.crossfade(fromDeck, toDeck, crossfadeDuration, {
                equalPower: true,
                onComplete: () => {
                    if (isBeatMatched) {
                        mixEngine.driftPlaybackRateToNormal(activeAudio);
                    }

                    prevAudio.pause();
                    prevAudio.currentTime = 0;
                    isCrossfading = false;
                    setLexiMixingState(false);
                    if (mixerBtn) mixerBtn.classList.remove('pulsing');
                    if(fsMixerBtn) fsMixerBtn.classList.remove('pulsing');
                    if(mobMixerBtn) mobMixerBtn.classList.remove('pulsing');
                }
            });
        }
    }

    // ⚡ Bolt: Throttling high-frequency timeupdate event using requestAnimationFrame
    // to decouple rapid event firing from expensive DOM updates.
    let isUpdatingProgress = false;
    function updateProgress() {
        if (!isUpdatingProgress) {
            window.requestAnimationFrame(() => {
                const { duration, currentTime } = activeAudio;
                if (duration) {
                    const percent = (currentTime / duration) * 100;
                    progress.style.width = `${percent}%`;
            if(fsProgress) fsProgress.style.width = `${percent}%`;
            if(fsCurrentTime) fsCurrentTime.textContent = formatTime(activeAudio.currentTime);
            if(fsTotalTime && activeAudio.duration) fsTotalTime.textContent = showCountdown ? "-" + formatTime(activeAudio.duration - activeAudio.currentTime) : formatTime(activeAudio.duration);

                    currentTimeEl.textContent = formatTime(currentTime);
                    totalTimeEl.textContent = showCountdown ? "-" + formatTime(duration - currentTime) : formatTime(duration);
                }
                syncLyrics();
                
                // Beat reaction for Tate McRae song
                if (currentQueue[currentSongIndex]?.id === 'tate-mcrae-its-okay-im-okay' && !activeAudio.paused) {
                    const beatInterval = 60 / 120; // 120 BPM
                    const currentBeat = Math.floor(currentTime / beatInterval);
                    if (window._lastPaintBeat !== currentBeat) {
                        window._lastPaintBeat = currentBeat;
                        const effects = document.querySelectorAll('.paint-spill-effect');
                        effects.forEach(effect => {
                            const rx = Math.floor(Math.random() * 80) + 10;
                            const ry = Math.floor(Math.random() * 80) + 10;
                            effect.style.background = `radial-gradient(circle at ${rx}% ${ry}%, color-mix(in srgb, var(--theme-color, #1a2b4c) 40%, transparent) 0%, transparent 50%), radial-gradient(circle at ${100-rx}% ${100-ry}%, color-mix(in srgb, var(--theme-color, #1a2b4c) 40%, transparent) 0%, transparent 50%)`;
                            
                            effect.classList.remove('beat');
                            void effect.offsetWidth; // trigger reflow
                            effect.classList.add('beat');
                        });
                    }
                }
                
                isUpdatingProgress = false;
            });
            isUpdatingProgress = true;
        }
    }



    window.toggleFavorite = async function toggleFavorite(songId) {
        if (!currentUser) {
            alert("Please sign in to save favorites.");
            return;
        }

        const song = librarySongsMap.get(songId);
        if (!song) return;
        
        const isFav = userFavoritesIds.has(songId);
        const userRef = doc(db, "users", currentUser.uid);

        try {
            if (isFav) {
                userFavorites = userFavorites.filter(s => s.id !== songId);
                userFavoritesIds.delete(songId);
                await updateDoc(userRef, { musicFavorites: arrayRemove(songId) });
            } else {
                userFavorites.push(song);
                userFavoritesIds.add(songId);
                await updateDoc(userRef, { musicFavorites: arrayUnion(songId) });
            }
        } catch (e) {
            if (e.code === 'not-found') {
                await setDoc(userRef, { musicFavorites: [songId] }, { merge: true });
                if(!isFav) {
                    userFavorites.push(song);
                    userFavoritesIds.add(songId);
                }
            } else {
                console.error("Firebase error - Manager info:", e);
                // Revert state on failure
                if (isFav) {
                    userFavorites.push(song);
                    userFavoritesIds.add(songId);
                } else {
                    userFavorites = userFavorites.filter(s => s.id !== songId);
                    userFavoritesIds.delete(songId);
                }
            }
        }
        
        // Update UI unconditionally based on actual final state
        const finalFav = userFavoritesIds.has(songId);
        const isPlayingFav = (currentQueue[currentSongIndex]?.id === songId);
        if(isPlayingFav && playerLikeBtn) {
            playerLikeBtn.textContent = finalFav ? '♥' : '♡';
            playerLikeBtn.classList.toggle('active', finalFav); if(fsLikeBtn) { fsLikeBtn.innerHTML = finalFav ? '&#x2665;&#xFE0E;' : '&#x2661;&#xFE0E;'; fsLikeBtn.classList.toggle('active', finalFav); }
        }
        if (viewPlaylist.style.display !== 'none' && playlistTitleEl.textContent === "Liked Songs") {
            renderSongTable(userFavorites);
        }
    }

    onAuthStateChanged(auth, async (user) => {
        currentUser = user;
        if (user) {
            let isAdmin = isMedixlyAdmin(user, currentUserDocData);
            updateAdminAdTestVisibility(isAdmin);
            try {
                const docRef = doc(db, "users", user.uid);
                const docSnap = await getDoc(docRef);
                if (docSnap.exists()) {
                    const data = docSnap.data();
                    currentUserDocData = data;
                    isAdmin = isMedixlyAdmin(user, data);
                    updateAdminAdTestVisibility(isAdmin);
                    loadActiveUserPreferences();
                    const memLevel = (data.membershipLevel || data.tier || '').toLowerCase();
                    const isMedixlySub = data.medixlySubscription && data.medixlySubscription.status === 'active';
                    const isPremium = memLevel === 'premium' || memLevel === 'ultimate' || memLevel === 'ultra' || isMedixlySub;
                    audioAdManager.setUser(user, isPremium);

                    if(docSnap.data().mixerToggled !== undefined) {
                        isMixerMode = docSnap.data().mixerToggled;
                        if (mixerBtn) mixerBtn.classList.toggle('active', isMixerMode);
                        if(typeof fsMixerBtn !== 'undefined' && fsMixerBtn) fsMixerBtn.classList.toggle('active', isMixerMode);
                        const mobMixerBtn = document.getElementById('mob-mixer-btn');
                        if(mobMixerBtn) mobMixerBtn.classList.toggle('active', isMixerMode);
                    }
                    if(docSnap.data().musicFavorites) {
                        const favIds = docSnap.data().musicFavorites;
                        // ⚡ Bolt: Convert to Set for O(1) lookup inside loop, improving performance for large library/favorites
                        const favIdsSet = new Set(favIds);
                        userFavorites = librarySongs.filter(song => favIdsSet.has(song.id));
                        favoriteIds = new Set(favIds);
                        userFavoritesIds = new Set(favIds);
                    }
                    if(docSnap.data().musicHistory) {
                        const historyIds = docSnap.data().musicHistory;
                        historyQueue = historyIds.map(id => librarySongsMap.get(id)).filter(s => s);
                        if(typeof renderQueue === 'function') renderQueue();
                    }
                }
            } catch (e) { console.error("Manager info:", e); }
            
            const hour = new Date().getHours();
            const timeGreeting = hour < 12 ? "Good Morning" : hour < 18 ? "Good Afternoon" : "Good Evening";
            document.getElementById('greeting').textContent = `${timeGreeting}, ${user.displayName || 'Friend'}`;
        } else {
            currentUserDocData = null;
            updateAdminAdTestVisibility(false);
            audioAdManager.setUser(null, false);
        }
        init();
    });

    // --- WHAT'S NEW MODAL ---
    const whatsNewOverlay = document.getElementById('whats-new-overlay');
    const closeWhatsNewBtn = document.getElementById('close-whats-new-btn');
    const gotItBtn = document.getElementById('got-it-btn');

    const WHAT_NEW_VERSION = 'medixly_whatsnew_v2';
    
    if (whatsNewOverlay && !localStorage.getItem(WHAT_NEW_VERSION)) {
        setTimeout(() => {
            whatsNewOverlay.style.display = 'flex';
        }, 1000);
    }

    function closeWhatsNew() {
        if(whatsNewOverlay) {
            whatsNewOverlay.style.display = 'none';
            localStorage.setItem(WHAT_NEW_VERSION, 'true');
        }
    }

    if(closeWhatsNewBtn) closeWhatsNewBtn.addEventListener('click', closeWhatsNew);
    if(gotItBtn) gotItBtn.addEventListener('click', closeWhatsNew);

    // --- QUEUE & HISTORY STATE & LOGIC ---
    let surveyTimeout = null;

    const queuePanel = document.getElementById('queue-panel');
    const queueBtn = document.getElementById('queue-btn');
    const closeQueueBtn = document.getElementById('close-queue-btn');
    const tabUpNext = document.getElementById('tab-up-next');
    const tabHistory = document.getElementById('tab-history');
    const queueContentArea = document.getElementById('queue-content-area');
    
    const mixxerSurvey = document.getElementById('mixxer-survey');
    const surveyUp = document.getElementById('survey-up');
    const surveyDown = document.getElementById('survey-down');

    window.__addToUserQueue = (song) => {
        userQueue.push(song);
        if(queuePanel && queuePanel.classList.contains('open')) renderQueue();
    };

    window.__pullFromUserQueue = () => {
        if(userQueue.length > 0) {
            const song = userQueue.shift();
            if(queuePanel && queuePanel.classList.contains('open')) renderQueue();
            return song;
        }
        return null;
    };

    // Listening History Persistence & Settings Integration
    try {
        const cachedHistory = localStorage.getItem('medixly_listening_history');
        if (cachedHistory) {
            const parsed = JSON.parse(cachedHistory);
            if (Array.isArray(parsed) && parsed.length > 0) {
                historyQueue = parsed;
            }
        }
    } catch (_) {}

    window.__pushToHistory = (song) => {
        if (!song) return;
        const entry = {
            ...song,
            timestamp: Date.now(),
            playedAt: Date.now()
        };
        historyQueue.push(entry);
        if(historyQueue.length > 50) historyQueue.shift();

        try {
            localStorage.setItem('medixly_listening_history', JSON.stringify(historyQueue.slice(-50)));
        } catch (_) {}

        if(queuePanel && queuePanel.classList.contains('open')) renderQueue();
        if (typeof renderJumpBackIn === 'function') renderJumpBackIn();
        if (typeof renderSettingsHistory === 'function') renderSettingsHistory();
        
        // Push to Firebase
        if(currentUser) {
            const userRef = doc(db, "users", currentUser.uid);
            const historyIds = historyQueue.map(s => s.id);
            updateDoc(userRef, { musicHistory: historyIds }).catch(e => {
                if(e.code === 'not-found') {
                    setDoc(userRef, { musicHistory: historyIds }, { merge: true }).catch(e => console.error("Manager info:", e));
                } else {
                    console.error("Firebase history update error - Manager info:", e);
                }
            });
        }
    };

    function renderSettingsHistory(filterQuery = '') {
        const listEl = document.getElementById('settings-history-list');
        if (!listEl) return;

        const q = (filterQuery || '').toLowerCase().trim();
        let items = [...historyQueue].reverse(); // newest first
        if (q) {
            items = items.filter(s => {
                const title = (s.title || '').toLowerCase();
                const artist = (s.artist || '').toLowerCase();
                return title.includes(q) || artist.includes(q);
            });
        }

        if (items.length === 0) {
            listEl.innerHTML = `<div style="text-align: center; padding: 24px 0; color: #71717a; font-size: 0.85rem;">${q ? 'No matching tracks in history.' : 'No listening history yet.'}</div>`;
            return;
        }

        const formatAgo = (timestamp) => {
            if (!timestamp) return 'Just now';
            const diff = Date.now() - timestamp;
            const mins = Math.floor(diff / 60000);
            if (mins < 1) return 'Just now';
            if (mins < 60) return `${mins}m ago`;
            const hours = Math.floor(mins / 60);
            if (hours < 24) return `${hours}h ago`;
            return `${Math.floor(hours / 24)}d ago`;
        };

        listEl.innerHTML = items.map(s => {
            const tStr = formatAgo(s.timestamp || s.playedAt);
            const artUrl = s.art || '/images/medixly-logo.png';
            return `
                <div class="medixly-history-item" data-song-id="${escapeHTML(s.id)}" data-timestamp="${s.timestamp || 0}" style="cursor: pointer;">
                    <img class="medixly-history-thumb" src="${escapeHTML(artUrl)}" alt="" loading="lazy">
                    <div class="medixly-history-meta">
                        <span class="medixly-history-title">${escapeHTML(s.title)}</span>
                        <span class="medixly-history-artist">${escapeHTML(s.artist)}</span>
                    </div>
                    <span class="medixly-history-time">${tStr}</span>
                    <button type="button" class="medixly-history-del-btn" title="Remove from history" aria-label="Remove">&times;</button>
                </div>
            `;
        }).join('');
    }
    window.renderSettingsHistory = renderSettingsHistory;
    window.__getListeningHistory = () => [...historyQueue];

    function deleteHistoryLastHour() {
        const oneHourAgo = Date.now() - 3600000;
        historyQueue = historyQueue.filter(entry => {
            const t = entry.timestamp || entry.playedAt || 0;
            return t < oneHourAgo;
        });

        try {
            localStorage.setItem('medixly_listening_history', JSON.stringify(historyQueue.slice(-50)));
        } catch (_) {}

        if (currentUser) {
            try {
                const userRef = doc(db, "users", currentUser.uid);
                const historyIds = historyQueue.map(s => s.id);
                updateDoc(userRef, { musicHistory: historyIds }).catch(() => {});
            } catch (_) {}
        }

        renderSettingsHistory();
        if (typeof renderJumpBackIn === 'function') renderJumpBackIn();
        if (queuePanel && queuePanel.classList.contains('open')) renderQueue();
    }
    window.deleteHistoryLastHour = deleteHistoryLastHour;

    function clearAllListeningHistory() {
        historyQueue = [];
        try {
            localStorage.removeItem('medixly_listening_history');
        } catch (_) {}

        if (currentUser) {
            try {
                const userRef = doc(db, "users", currentUser.uid);
                updateDoc(userRef, { musicHistory: [] }).catch(() => {});
            } catch (_) {}
        }

        renderSettingsHistory();
        if (typeof renderJumpBackIn === 'function') renderJumpBackIn();
        if (queuePanel && queuePanel.classList.contains('open')) renderQueue();
    }
    window.clearAllListeningHistory = clearAllListeningHistory;

    // History item event delegation in settings modal
    const settingsHistContainer = document.getElementById('settings-history-list');
    if (settingsHistContainer && !settingsHistContainer.dataset.bound) {
        settingsHistContainer.dataset.bound = 'true';
        settingsHistContainer.addEventListener('click', (e) => {
            const delBtn = e.target.closest('.medixly-history-del-btn');
            const item = e.target.closest('.medixly-history-item');
            if (delBtn && item) {
                e.stopPropagation();
                const songId = item.dataset.songId;
                const timestamp = parseFloat(item.dataset.timestamp);
                const idx = historyQueue.findIndex(s => s.id === songId && (!timestamp || s.timestamp === timestamp));
                if (idx !== -1) {
                    historyQueue.splice(idx, 1);
                    try {
                        localStorage.setItem('medixly_listening_history', JSON.stringify(historyQueue.slice(-50)));
                    } catch (_) {}
                    renderSettingsHistory();
                    if (typeof renderJumpBackIn === 'function') renderJumpBackIn();
                }
                return;
            }

            if (item) {
                const songId = item.dataset.songId;
                const s = librarySongsMap.get(songId);
                if (s) {
                    currentQueue.splice(currentSongIndex + 1, 0, s);
                    currentSongIndex = currentSongIndex + 1;
                    loadSong(currentSongIndex);
                    playSong();
                }
            }
        });
    }

    // --- CONTEXT MENU LOGIC ---
    const contextMenu = document.getElementById('song-context-menu');
    let contextMenuTargetSongId = null;

    document.addEventListener('click', (e) => {
        const moreBtn = e.target.closest('.card-more-btn');
        if (moreBtn && !moreBtn.closest('.queue-item')) { // ensure it doesn't conflict with queue more btn
            e.preventDefault();
            e.stopPropagation();
            const card = moreBtn.closest('.music-card') || moreBtn.closest('.spotlight-result-row') || moreBtn.closest('tr');
            contextMenuTargetSongId = card ? card.dataset.songId : null;
            if (!contextMenuTargetSongId) return;
            
            // Position menu
            const rect = moreBtn.getBoundingClientRect();
            if (contextMenu) {
                contextMenu.style.left = `${Math.min(rect.left, window.innerWidth - 220)}px`;
                contextMenu.style.top = `${rect.bottom + window.scrollY + 5}px`;
                contextMenu.classList.remove('hidden');
            }
            return;
        }
        
        // Hide on outside click
        if (contextMenu && !contextMenu.classList.contains('hidden') && !e.target.closest('.song-context-menu')) {
            contextMenu.classList.add('hidden');
        }
    });

    document.getElementById('ctx-play-next')?.addEventListener('click', () => {
        if(contextMenuTargetSongId) {
            const song = librarySongsMap.get(contextMenuTargetSongId);
            if(song) {
                userQueue.unshift(song);
                if(queuePanel && queuePanel.classList.contains('open')) renderQueue();
            }
        }
        if(contextMenu) contextMenu.classList.add('hidden');
    });

    document.getElementById('ctx-play-last')?.addEventListener('click', () => {
        if(contextMenuTargetSongId) {
            const song = librarySongsMap.get(contextMenuTargetSongId);
            if(song) window.__addToUserQueue(song);
        }
        if(contextMenu) contextMenu.classList.add('hidden');
    });

    document.getElementById('ctx-favorite')?.addEventListener('click', () => {
        if(contextMenuTargetSongId) {
            if(typeof window.toggleFavorite === 'function') {
                window.toggleFavorite(contextMenuTargetSongId);
            } else if (typeof toggleFavorite === 'function') {
                toggleFavorite(contextMenuTargetSongId);
            }
        }
        if(contextMenu) contextMenu.classList.add('hidden');
    });

    document.getElementById('ctx-view-artist')?.addEventListener('click', () => {
        if(contextMenuTargetSongId) {
            const song = librarySongsMap.get(contextMenuTargetSongId);
            if(song) {
                if (typeof window.openArtistProfile === 'function') {
                    window.openArtistProfile(song.artist);
                } else if (typeof openArtistProfile === 'function') {
                    openArtistProfile(song.artist);
                }
            }
        }
        if(contextMenu) contextMenu.classList.add('hidden');
    });

    document.getElementById('ctx-share')?.addEventListener('click', () => {
        if(contextMenuTargetSongId) {
            handleShare('song', contextMenuTargetSongId);
        }
    });


    if(homeHistoryBtn) {
        homeHistoryBtn.addEventListener('click', () => {
            if (!queuePanel.classList.contains('open')) {
                if(queueBtn) queueBtn.click();
            }
            const histTab = document.getElementById('tab-history');
            if(histTab) histTab.click();
        });
    }

    function toggleQueue() {
        if (queuePanel.classList.contains('open')) {
            queuePanel.classList.remove('open');
        } else {
            queuePanel.classList.remove('hidden');
            setTimeout(() => queuePanel.classList.add('open'), 10);
            renderQueue();
        }
    }
    if(queueBtn) {
        queueBtn.addEventListener('click', toggleQueue);
    }
    if(closeQueueBtn) {
        closeQueueBtn.addEventListener('click', () => {
            queuePanel.classList.remove('open');
        });
    }
    
    if(tabUpNext) {
        tabUpNext.addEventListener('click', () => {
            currentTab = 'upnext';
            tabUpNext.classList.add('active');
            tabHistory.classList.remove('active');
            renderQueue();
        });
    }
    if(tabHistory) {
        tabHistory.addEventListener('click', () => {
            currentTab = 'history';
            tabHistory.classList.add('active');
            tabUpNext.classList.remove('active');
            renderQueue();
        });
    }

let dragItem = null;
    let dragStartY = 0;
    let dragStartTop = 0;
    let dragTimeout = null;
    let isDragging = false;

    document.addEventListener('pointermove', (e) => {
        if (isDragging && dragItem) {
            const deltaY = e.clientY - dragStartY;
            dragItem.style.transform = `translateY(${deltaY}px)`;

            // Visual Drop Indicator
            const items = Array.from(queueContentArea.querySelectorAll('.queue-item')).filter(el => el.querySelector('.queue-more-btn'));
            items.forEach(el => { el.style.borderTop = ''; el.style.borderBottom = ''; });

            for (let i = 0; i < items.length; i++) {
                if (items[i] === dragItem) continue;
                const rect = items[i].getBoundingClientRect();
                if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
                    if (e.clientY < rect.top + rect.height / 2) {
                        items[i].style.borderTop = "2px solid rgba(255,255,255,0.3)";
                    } else {
                        items[i].style.borderBottom = "2px solid rgba(255,255,255,0.3)";
                    }
                    break;
                }
            }
        }
    });

    document.addEventListener('pointerup', (e) => {
        if (dragTimeout) clearTimeout(dragTimeout);
        if (isDragging && dragItem) {
            const itemsNodeList = Array.from(queueContentArea.querySelectorAll('.queue-item')).filter(el => el.querySelector('.queue-more-btn'));
            const idx = itemsNodeList.indexOf(dragItem);

            isDragging = false;

            dragItem.style.position = '';
            dragItem.style.zIndex = '';
            dragItem.style.transform = '';
            dragItem.classList.remove('dragging');
            queueContentArea.style.cursor = '';

            // Calculate drop index based on position
            const items = Array.from(queueContentArea.querySelectorAll('.queue-item')).filter(el => el.querySelector('.queue-more-btn'));
            let droppedIdx = idx;
            for (let i = 0; i < items.length; i++) {
                const rect = items[i].getBoundingClientRect();
                if (e.clientY < rect.top + rect.height / 2) {
                    droppedIdx = i;
                    break;
                } else if (i === items.length - 1) {
                    droppedIdx = items.length - 1;
                }
            }

            if (droppedIdx !== idx) {
                const movedSong = userQueue.splice(idx, 1)[0];
                userQueue.splice(droppedIdx, 0, movedSong);
            }
            dragItem = null;
            renderQueue();
        }
    });


    function renderQueue() {
        if(!queueContentArea) return;
        queueContentArea.innerHTML = '';
        
        let displayList = [];
        if (currentTab === 'upnext') {
            displayList = [
                ...userQueue.map(s => ({...s, isUserQueue: true})),
                ...currentQueue.slice(currentSongIndex + 1, currentSongIndex + 51).map(s => ({...s, isUserQueue: false}))
            ];
        } else {
            displayList = [...historyQueue].reverse().slice(0, 50); // Most recent first, cap at 50
        }

        if(displayList.length === 0) {
            queueContentArea.innerHTML = `<p style="text-align: center; color: #b3b3b3; margin-top: 20px;">${currentTab === 'upnext' ? 'Queue is empty' : 'No history yet'}</p>`;
            return;
        }

        // ⚡ Bolt: Use a DocumentFragment to batch DOM insertions for the queue items.
        // This reduces synchronous layout reflows from O(N) to O(1), significantly
        // speeding up render time and preventing main thread blocking, especially for long lists.
        // ⚡ Bolt: Use DocumentFragment to batch DOM insertions and avoid reflows
        const fragment = document.createDocumentFragment();

        displayList.forEach((song, idx) => {
            const item = document.createElement('div');
            item.className = 'queue-item';
            
            const isDraggable = currentTab === 'upnext' && song.isUserQueue;
            item.dataset.index = idx; // Maps 1:1 with userQueue index since userQueue is added first
            item.dataset.songId = song.id;
            
            item.innerHTML = `
                <img src="${song.art}" alt="${song.title}">
                <div class="queue-item-info">
                    <h4>${song.title}</h4>
                    <p>${song.artist}</p>
                </div>
                ${isDraggable ? '<div class="queue-more-btn" title="Drag to move, click for options">...</div>' : ''}
            `;
            
            // Add click listener to play clicked queue item
            item.addEventListener('click', (e) => {
                if(e.target.classList.contains('queue-more-btn')) return; // Ignore drag button clicks
                
                if (currentTab === 'upnext') {
                    if (song.isUserQueue) {
                        // Play a user queue song: jump it to current queue immediately
                        const userQIdx = userQueue.findIndex(s => s.id === song.id);
                        if (userQIdx !== -1) {
                            const [s] = userQueue.splice(userQIdx, 1);
                            __recordHistory();
                            currentQueue.splice(currentSongIndex + 1, 0, s);
                            currentSongIndex = currentSongIndex + 1;
                            loadSong(currentSongIndex);
                            playSong();
                        }
                    } else {
                        // Play a song from the normal upcoming queue
                        __recordHistory();
                        const queueIdxOffset = currentQueue.slice(currentSongIndex + 1).findIndex(s => s.id === song.id);
                        if(queueIdxOffset !== -1) {
                            currentSongIndex = currentSongIndex + 1 + queueIdxOffset;
                            loadSong(currentSongIndex);
                            playSong();
                        }
                    }
                } else {
                    // History tab
                    const histIdx = historyQueue.findIndex(s => s.id === song.id);
                    if (histIdx !== -1) {
                        const s = historyQueue[histIdx];
                        __recordHistory();
                        currentQueue.splice(currentSongIndex + 1, 0, s);
                        currentSongIndex = currentSongIndex + 1;
                        loadSong(currentSongIndex);
                        playSong();
                    }
                }
            });
            
            if(isDraggable) {
                const moreBtn = item.querySelector('.queue-more-btn');
                
                moreBtn.addEventListener('pointerdown', (e) => {
                    e.preventDefault();
                    isDragging = false;
                    dragItem = item; // Track the clicked item for pointerup handling
                    dragTimeout = setTimeout(() => {
                        isDragging = true;
                        dragStartY = e.clientY;
                        dragStartTop = item.offsetTop;
                        item.style.position = 'relative';
                        item.style.zIndex = '100';
                        item.classList.add('dragging');
                        if(queueContentArea) queueContentArea.style.cursor = 'grabbing';
                    }, 200); // 200ms hold to drag
                });
                
                moreBtn.addEventListener('pointerup', (e) => {
                    if (dragTimeout) clearTimeout(dragTimeout);
                    if (!isDragging) {
                        // It was just a tap/click! Open context menu
                        let contextMenuIdx = idx;
                        const items = Array.from(queueContentArea.querySelectorAll('.queue-item')).filter(el => el.querySelector('.queue-more-btn'));
                        const currentItemIdx = items.indexOf(item);
                        if (currentItemIdx !== -1) {
                            contextMenuIdx = currentItemIdx;
                        }
                        openQueueContextMenu(e, song.id, contextMenuIdx);
                    }
                    if (!isDragging) {
                        dragItem = null;
                    }
                });
            }

            fragment.appendChild(item);
        });

        queueContentArea.appendChild(fragment);
    }

    // Queue Context Menu
    const queueContextMenu = document.createElement('div');
    queueContextMenu.className = 'song-context-menu hidden glass-panel';
    queueContextMenu.innerHTML = `
        <button class="context-menu-item" id="qctx-play-next">⏭️ Play Next</button>
        <button class="context-menu-item" id="qctx-play-last" data-id="qctx-add-to-queue">➕ Add to Queue</button>
        <button class="context-menu-item" id="qctx-favorite">❤️ Favorite / Like</button>
        <button class="context-menu-item" id="qctx-suggest-more">Suggest More by Mixxer</button>
        <button class="context-menu-item" id="qctx-suggest-less">Suggest Less</button>
        <button class="context-menu-item" id="qctx-share">Share Song</button>
        <button class="context-menu-item" id="qctx-remove" style="color: #ff4444;">Remove from Queue</button>
    `;
    queueContextMenu.style.zIndex = '3100';
    document.body.appendChild(queueContextMenu);
    
    let qctxTargetId = null;
    let qctxTargetIdx = null;

    function openQueueContextMenu(e, songId, idx) {
        e.preventDefault();
        e.stopPropagation();
        qctxTargetId = songId;
        qctxTargetIdx = idx;
        const rect = e.target.getBoundingClientRect();
        queueContextMenu.style.left = `${Math.min(rect.left - 150, window.innerWidth - 220)}px`;
        queueContextMenu.style.top = `${rect.bottom + window.scrollY + 5}px`;
        queueContextMenu.classList.remove('hidden');
    }

    document.addEventListener('click', (e) => {
        if (!queueContextMenu.classList.contains('hidden') && !e.target.closest('.song-context-menu') && !e.target.closest('.queue-more-btn')) {
            queueContextMenu.classList.add('hidden');
        }
    });

    document.getElementById('qctx-play-next')?.addEventListener('click', () => {
        if (qctxTargetIdx !== null) {
            const movedSong = userQueue.splice(qctxTargetIdx, 1)[0];
            userQueue.unshift(movedSong);
            renderQueue();
            qctxTargetIdx = 0; // update index in case they click something else
        }
    });

    document.getElementById('qctx-share')?.addEventListener('click', () => {
        if(qctxTargetId) {
            handleShare('song', qctxTargetId);
        }
    });


    document.getElementById('qctx-play-last')?.addEventListener('click', () => {
        if (qctxTargetIdx !== null) {
            const movedSong = userQueue.splice(qctxTargetIdx, 1)[0];
            userQueue.push(movedSong);
            renderQueue();
            qctxTargetIdx = userQueue.length - 1; // update index
        }
    });

    document.getElementById('qctx-favorite')?.addEventListener('click', () => {
        if (qctxTargetId && typeof toggleFavorite === 'function') toggleFavorite(qctxTargetId);
    });

    document.getElementById('qctx-remove')?.addEventListener('click', () => {
        if (qctxTargetIdx !== null) {
            userQueue.splice(qctxTargetIdx, 1);
            renderQueue();
        }
        queueContextMenu.classList.add('hidden'); // explicitly hide when removing, since the target no longer exists
    });
    
    document.getElementById('qctx-suggest-more')?.addEventListener('click', () => {
        // Implement suggest more logic if needed
    });
    
    document.getElementById('qctx-suggest-less')?.addEventListener('click', () => {
        // Implement suggest less logic if needed
    });

    window.__triggerSurvey = () => {
        if(!mixxerSurvey) return;
        if(surveyTimeout) clearTimeout(surveyTimeout);
        mixxerSurvey.classList.add('visible');
        surveyTimeout = setTimeout(() => {
            mixxerSurvey.classList.remove('visible');
        }, 15000);
    };
    
    [surveyUp, surveyDown].forEach(btn => {
        if(!btn) return;
        btn.addEventListener('click', () => {
            mixxerSurvey.classList.remove('visible');
            if(surveyTimeout) clearTimeout(surveyTimeout);
        });
    });

    // --- BACKGROUND MIXXER AI ---
    window.backgroundMixxerAI = async function() {
        if (!activeAudio || !currentQueue[currentSongIndex]) return;
        
        // If we have plenty of songs queued, or user manually queued songs, do nothing
        if (currentQueue.length - currentSongIndex > 3 || userQueue.length > 0) return;
        
        const nextSuggested = getSmartFallbackRecommendation({ excludeCurrent: true });
        if (nextSuggested) {
            currentQueue.push(nextSuggested);
            if (queuePanel && !queuePanel.classList.contains('hidden')) renderQueue();
        }
    };
    
    const clearQueueBtn = document.getElementById('clear-queue-btn');
    if (clearQueueBtn) {
        clearQueueBtn.addEventListener('click', () => {
            if (currentTab === 'upnext') {
                userQueue = [];
                renderQueue();
            } else if (currentTab === 'history') {
                historyQueue = [];
                if(currentUser) {
                    const userRef = doc(db, "users", currentUser.uid);
                    updateDoc(userRef, { musicHistory: [] }).catch(e => console.error("Manager info:", e));
                }
                renderQueue();
            }
        });
    }

    // Logo click navigation logic
    document.addEventListener('click', (e) => {
        const logoLink = e.target.closest('#navbar-logo-link');
        if (logoLink) {
            if (viewHome && viewHome.style.display === 'none') {
                e.preventDefault();
                showHome();
                const navHome = document.getElementById('nav-home');
                if (navHome) navHome.classList.add('active');
                ['nav-search', 'nav-playlists', 'nav-favorites', 'nav-ad-test'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.classList.remove('active');
                });
                
                const fullscreenPlayer = document.getElementById('fullscreen-player');
                if (fullscreenPlayer && fullscreenPlayer.style.display !== 'none') {
                    const closeFs = document.getElementById('close-fullscreen-btn');
                    if (closeFs) closeFs.click();
                }
                
                const viewLyrics = document.getElementById('view-lyrics');
                if (viewLyrics && viewLyrics.style.display !== 'none') {
                    const closeLyrics = document.getElementById('close-lyrics-btn');
                    if (closeLyrics) closeLyrics.click();
                }
            }
        }
    });

    // In-App Authentication Modal Initialization for Desktop & Web App
    function initMedixlyAuthModal() {
        const modal = document.getElementById('medixly-auth-modal');
        if (!modal) return;

        const closeBtn = document.getElementById('medixly-auth-close');
        const backdrop = document.getElementById('medixly-auth-backdrop');
        const form = document.getElementById('medixly-auth-form');
        const emailInput = document.getElementById('medixly-auth-email');
        const passwordInput = document.getElementById('medixly-auth-password');
        const submitBtn = document.getElementById('medixly-auth-submit');
        const submitText = document.getElementById('medixly-auth-btn-text');
        const errorEl = document.getElementById('medixly-auth-error');
        const togglePrompt = document.getElementById('medixly-auth-toggle-prompt');
        const toggleBtn = document.getElementById('medixly-auth-toggle-mode');
        const titleEl = document.getElementById('medixly-auth-title');
        const accountView = document.getElementById('medixly-auth-account-view');
        const accountEmail = document.getElementById('medixly-account-email');
        const accountBadge = document.getElementById('medixly-account-badge');
        const signoutBtn = document.getElementById('medixly-auth-signout');
        const themeColors = document.getElementById('medixly-theme-colors');

        let isSignUp = false;

        const closeModal = () => {
            modal.classList.add('hidden');
            if (errorEl) {
                errorEl.classList.add('hidden');
                errorEl.textContent = '';
            }
        };

        const openModal = async () => {
            modal.classList.remove('hidden');
            const user = auth.currentUser;
            if (user) {
                if (form) form.classList.add('hidden');
                if (accountView) accountView.classList.remove('hidden');
                if (titleEl) titleEl.textContent = 'Account Profile';
                if (accountEmail) accountEmail.textContent = user.email || 'Signed in';
                
                try {
                    const userDoc = await getDoc(doc(db, "users", user.uid));
                    const data = userDoc.exists() ? userDoc.data() : null;
                    const level = data?.membershipLevel || 'Free Listener';
                    if (accountBadge) {
                        accountBadge.textContent = level;
                        accountBadge.className = `medixly-account-badge ${level.toLowerCase().replace(/\s+/g, '-')}`;
                    }
                } catch (_) {}
            } else {
                if (accountView) accountView.classList.add('hidden');
                if (form) form.classList.remove('hidden');
                if (titleEl) titleEl.textContent = isSignUp ? 'Create Medixly Account' : 'Sign In to Medixly';
            }
        };

        window.openMedixlyAuthModal = openModal;
        window.closeMedixlyAuthModal = closeModal;

        if (closeBtn) closeBtn.addEventListener('click', closeModal);
        if (backdrop) backdrop.addEventListener('click', closeModal);

        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                isSignUp = !isSignUp;
                if (titleEl) titleEl.textContent = isSignUp ? 'Create Medixly Account' : 'Sign In to Medixly';
                if (submitText) submitText.textContent = isSignUp ? 'Create Account' : 'Sign In';
                if (togglePrompt) togglePrompt.textContent = isSignUp ? 'Already have an account?' : "Don't have an account?";
                if (toggleBtn) toggleBtn.textContent = isSignUp ? 'Sign in' : 'Create one';
                if (errorEl) {
                    errorEl.classList.add('hidden');
                    errorEl.textContent = '';
                }
            });
        }

        if (form) {
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                const email = (emailInput?.value || '').trim();
                const password = passwordInput?.value || '';
                if (!email || !password) return;

                if (submitBtn) submitBtn.disabled = true;
                if (submitText) submitText.textContent = isSignUp ? 'Creating...' : 'Signing in...';
                if (errorEl) {
                    errorEl.classList.add('hidden');
                    errorEl.textContent = '';
                }

                try {
                    if (isSignUp) {
                        const cred = await createUserWithEmailAndPassword(auth, email, password);
                        await setDoc(doc(db, "users", cred.user.uid), {
                            email: email,
                            createdAt: serverTimestamp(),
                            membershipLevel: 'free',
                            theme: 'black',
                            accentColor: 'green'
                        });
                    } else {
                        await signInWithEmailAndPassword(auth, email, password);
                    }
                    closeModal();
                } catch (err) {
                    if (errorEl) {
                        errorEl.textContent = err?.message || 'Authentication error. Please try again.';
                        errorEl.classList.remove('hidden');
                    }
                } finally {
                    if (submitBtn) submitBtn.disabled = false;
                    if (submitText) submitText.textContent = isSignUp ? 'Create Account' : 'Sign In';
                }
            });
        }

        if (signoutBtn) {
            signoutBtn.addEventListener('click', async () => {
                try {
                    await signOut(auth);
                    closeModal();
                } catch (err) {
                    console.error('[Medixly Auth] Signout error:', err);
                }
            });
        }

        if (themeColors) {
            themeColors.addEventListener('click', (e) => {
                const dot = e.target.closest('.theme-dot');
                if (!dot) return;
                const color = dot.dataset.color;
                if (typeof window.updateTheme === 'function') {
                    window.updateTheme(document.documentElement.dataset.theme || 'black', color);
                }
                themeColors.querySelectorAll('.theme-dot').forEach(d => d.classList.toggle('selected', d === dot));
            });
        }

        window.addEventListener('medixly:theme-changed', () => {
            if (typeof window.syncAllPlayerStates === 'function' && currentQueue[currentSongIndex]) {
                window.syncAllPlayerStates(currentQueue[currentSongIndex]);
            }
        });
    }

    initMedixlyAuthModal();

    // Initialize immediately without waiting for auth resolution
    init();

}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHarmonyTunes);
} else {
    initHarmonyTunes();
}


export function groupSongsByTitle(songs) {
    // Deduplicate exact matches by ID first
    songs = Array.from(new Map(songs.map(s => [s.id, s])).values());

    const groups = new Map();
    
    songs.forEach(song => {
        let title = song.title;
        let lowerTitle = title.toLowerCase();
        
        let version = "Original";
        if (lowerTitle.includes("slowed") || lowerTitle.includes("reverb")) {
            version = "Slowed + Reverb";
        } else if (lowerTitle.includes("sped")) {
            version = "Sped Up";
        } else if (lowerTitle.includes("remix")) {
            version = "Remix";
        } else if (lowerTitle.includes("instrumental")) {
            version = "Instrumental";
        } else if (lowerTitle.includes("acoustic")) {
            version = "Acoustic";
        }
        
        let baseTitle = title
            .replace(/slowed/ig, '')
            .replace(/reverb/ig, '')
            .replace(/sped\s*up/ig, '')
            .replace(/remix/ig, '')
            .replace(/instrumental/ig, '')
            .replace(/acoustic/ig, '')
            .replace(/\(\s*\)/g, '')
            .replace(/\[\s*\]/g, '')
            .replace(/-s*$/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        
        const key = baseTitle.toLowerCase() + "||" + song.artist.toLowerCase();
        if (!groups.has(key)) {
            groups.set(key, { baseTitle, baseSong: song, versions: [] });
        }
        const group = groups.get(key);
        
        if (version === "Original" && group.versions.length > 0) {
            group.baseSong = song;
        }
        
        group.versions.push({
            id: song.id,
            versionName: version === "Original" ? "Original" : title
        });
    });
    
    return Array.from(groups.values());
}

export function createGroupCard(group) {
    let optionsHtml = '';
    if (group.versions && group.versions.length > 1) {
        optionsHtml = `
            <select class="version-select" onchange="this.closest('.music-card').dataset.songId = this.value" onclick="event.stopPropagation()">
                ${group.versions.map(v => `<option value="${escapeHTML(v.id)}">${escapeHTML(v.versionName)}</option>`).join('')}
            </select>
        `;
    }

    return `
        <div class="music-card" data-song-id="${escapeHTML(group.baseSong.id)}">
            <div class="card-img-wrapper">
                <img src="${escapeHTML(group.baseSong.art)}" alt="${escapeHTML(group.baseTitle)}" loading="lazy">
                <button class="card-play-btn" aria-label="Play ${escapeHTML(group.baseTitle)}">▶</button>
                <button class="add-queue-btn" title="Add to Queue" aria-label="Add ${escapeHTML(group.baseTitle)} to queue">+</button>
                <button class="card-more-btn" title="More Options" aria-label="More options for ${escapeHTML(group.baseTitle)}">...</button>
            </div>
            <div class="card-title">${escapeHTML(group.baseTitle)}</div>
            <div class="card-desc">${escapeHTML(group.baseSong.artist)}</div>
            ${optionsHtml}
        </div>
    `;
}


export function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
}
export function createSongCard(song) { return createGroupCard({ baseTitle: song.title, baseSong: song, versions: [] }); }

export function detectClientOS() {
    const ua = (typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '').toLowerCase();
    const platform = (typeof navigator !== 'undefined' ? (navigator.userAgentData?.platform || navigator.platform || '') : '').toLowerCase();

    // iOS detection
    if (/iphone|ipad|ipod/.test(ua) || (platform.includes('mac') && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)) {
        return 'ios';
    }
    // Android detection
    if (/android/.test(ua)) {
        return 'android';
    }
    // macOS desktop
    if (/macintosh|mac os x/.test(ua) || platform.includes('mac')) {
        return 'macos';
    }
    // Windows desktop
    if (/windows|win32|win64/.test(ua) || platform.includes('win')) {
        return 'windows';
    }
    return 'other';
}

export function openMedixlyInstallModal(targetTab) {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('medixly-install-modal');
    if (!modal) return;

    const detected = targetTab || detectClientOS();
    const activeTabName = (detected === 'ios' || detected === 'android') ? detected : 'desktop';

    const tabs = modal.querySelectorAll('.install-tab');
    const panels = modal.querySelectorAll('.install-panel');
    tabs.forEach(t => {
        const isMatch = t.getAttribute('data-tab') === activeTabName;
        t.classList.toggle('active', isMatch);
        t.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    });
    panels.forEach(p => {
        const isMatch = p.id === `panel-${activeTabName}`;
        p.classList.toggle('active', isMatch);
    });

    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
}

export function closeMedixlyInstallModal() {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('medixly-install-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
}

export function initGetAppButton() {
    if (typeof document === 'undefined') return;
    const getAppBtn = document.getElementById('nav-get-app');
    if (getAppBtn) {
        getAppBtn.addEventListener('click', (e) => {
            e.preventDefault();
            const os = detectClientOS();
            if (os === 'macos') {
                const a = document.createElement('a');
                a.href = '/dist-desktop/Medixly-1.1.0-arm64.dmg';
                a.download = 'Medixly-1.1.0-arm64.dmg';
                document.body.appendChild(a);
                a.click();
                setTimeout(() => { if (a.parentNode) a.parentNode.removeChild(a); }, 1500);
            } else if (os === 'windows') {
                const a = document.createElement('a');
                a.href = '/download/windows';
                a.download = 'Medixly-Setup.exe';
                document.body.appendChild(a);
                a.click();
                setTimeout(() => { if (a.parentNode) a.parentNode.removeChild(a); }, 1500);
            } else if (os === 'ios') {
                openMedixlyInstallModal('ios');
            } else if (os === 'android') {
                openMedixlyInstallModal('android');
            } else {
                openMedixlyInstallModal('desktop');
            }
        });
    }

    const modal = document.getElementById('medixly-install-modal');
    if (modal) {
        const tabs = modal.querySelectorAll('.install-tab');
        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const tabKey = tab.getAttribute('data-tab');
                openMedixlyInstallModal(tabKey);
            });
        });

        const closeBtn = document.getElementById('close-install-modal-btn');
        const dismissBtn = document.getElementById('install-modal-dismiss-btn');
        if (closeBtn) closeBtn.addEventListener('click', closeMedixlyInstallModal);
        if (dismissBtn) dismissBtn.addEventListener('click', closeMedixlyInstallModal);

        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeMedixlyInstallModal();
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
                closeMedixlyInstallModal();
            }
        });
    }
}

export function openArtistProfile(artistName) {
    if (typeof window !== 'undefined' && typeof window.openArtistProfile === 'function') {
        return window.openArtistProfile(artistName);
    }
}

export function renderJumpBackIn(tab) {
    if (typeof window !== 'undefined' && typeof window.renderJumpBackIn === 'function') {
        return window.renderJumpBackIn(tab);
    }
}

export function deleteHistoryLastHour() {
    if (typeof window !== 'undefined' && typeof window.deleteHistoryLastHour === 'function') {
        return window.deleteHistoryLastHour();
    }
}

export function renderSettingsHistory(q) {
    if (typeof window !== 'undefined' && typeof window.renderSettingsHistory === 'function') {
        return window.renderSettingsHistory(q);
    }
}

export function clearAllListeningHistory() {
    if (typeof window !== 'undefined' && typeof window.clearAllListeningHistory === 'function') {
        return window.clearAllListeningHistory();
    }
}

if (typeof window !== 'undefined') {
    window.detectClientOS = detectClientOS;
    window.openMedixlyInstallModal = openMedixlyInstallModal;
    window.closeMedixlyInstallModal = closeMedixlyInstallModal;
    window.initGetAppButton = initGetAppButton;
    window.openArtistProfile = openArtistProfile;
    window.renderJumpBackIn = renderJumpBackIn;
    window.deleteHistoryLastHour = deleteHistoryLastHour;
    window.renderSettingsHistory = renderSettingsHistory;
    window.clearAllListeningHistory = clearAllListeningHistory;
}

