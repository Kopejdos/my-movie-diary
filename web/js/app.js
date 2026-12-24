// Vstupní bod webu: přihlášení, hlavička a router.

import {
    initAuth, onAuthChange, getUser, getProfile, hasGeneratedUsername, authRedirectResult, isRecoverySession,
    hasStoredSession, refreshAccount,
} from "./auth.js";
import { syncAccountLanguage } from "./account-language.js";
import { addRoute, setNotFound, startRouter, render, navigate, currentPath } from "./router.js";
import { TEXTS, format, monthYear } from "./texts.js";
import { h, mount, toast, loadingView } from "./dom.js";
import { initPwa, canInstall, promptInstall, onInstallChange, onUpdateAvailable } from "./pwa.js";
import { APP_VERSION, APP_UPDATED } from "./config.js";
import { refreshAchievements, tierLabel } from "./achievements.js";
import { warmOverview, invalidateProgress, saveCatalog } from "./data.js";
import { getPendingCount, refreshPendingCount, resetFriends } from "./social.js";
import { fetchCommunityLists } from "./lists.js";
import { tourFor, loadSeen } from "./guide.js";
import { applyBadges } from "./badges.js";
import { resetPerks } from "./perks.js";

// Přehled a detail kolekce se načítají hned (první, co uživatel uvidí);
// ostatní obrazovky až při prvním otevření – méně JavaScriptu při startu (V2.1.1)
import { universesView } from "./views/universes.js";
import { universeView } from "./views/universe.js";
import { notFoundView } from "./views/not-found.js";

/** Obrazovka načtená až při prvním použití (dynamický import). */
function lazy(load, name) {
    return async (container, context) => {
        mount(container, loadingView());
        const module = await load();
        return module[name](container, context);
    };
}

const loginView = lazy(() => import("./views/login.js"), "loginView");
const registerView = lazy(() => import("./views/register.js"), "registerView");
const profileView = lazy(() => import("./views/profile.js"), "profileView");
const settingsView = lazy(() => import("./views/settings.js"), "settingsView");
const watchlistView = lazy(() => import("./views/watchlist.js"), "watchlistView");
const searchView = lazy(() => import("./views/search.js"), "searchView");
const filmView = lazy(() => import("./views/film.js"), "filmView");
const comingSoonView = lazy(() => import("./views/upcoming.js"), "comingSoonView");
const friendsView = lazy(() => import("./views/friends.js"), "friendsView");
const compareView = lazy(() => import("./views/compare.js"), "compareView");
const statsView = lazy(() => import("./views/stats.js"), "statsView");
const publicProfileView = lazy(() => import("./views/public-profile.js"), "publicProfileView");
const adminUniversesView = lazy(() => import("./views/admin.js"), "adminUniversesView");
const adminUsersView = lazy(() => import("./views/admin.js"), "adminUsersView");
const adminWordsView = lazy(() => import("./views/admin.js"), "adminWordsView");
const adminRequestsView = lazy(() => import("./views/admin-requests.js"), "adminRequestsView");
const adminReportsView = lazy(() => import("./views/admin-reports.js"), "adminReportsView");
const adminActivityView = lazy(() => import("./views/admin-activity.js"), "adminActivityView");
const requestsView = lazy(() => import("./views/requests.js"), "requestsView");
const favoritesView = lazy(() => import("./views/favorites.js"), "favoritesView");
const listsView = lazy(() => import("./views/lists.js"), "listsView");
const listView = lazy(() => import("./views/list.js"), "listView");
const adminUniverseView = lazy(() => import("./views/admin-universe.js"), "adminUniverseView");
const adminBuilderView = lazy(() => import("./views/admin-builder.js"), "adminBuilderView");
const adminTranslationsView = lazy(() => import("./views/admin-translations.js"), "adminTranslationsView");
const aboutView = lazy(() => import("./views/about.js"), "aboutView");
const helpView = lazy(() => import("./views/help.js"), "helpView");
const forgotPasswordView = lazy(() => import("./views/password.js"), "forgotPasswordView");
const resetPasswordView = lazy(() => import("./views/password.js"), "resetPasswordView");

// Data přehledu se začnou stahovat hned – souběžně s přihlášením a profilem
if (currentPath() === "/") {
    warmOverview();
    fetchCommunityLists();          // řada Community dole na přehledu (v mezipaměti, V3.6.4)
}

// Cesty v aplikaci
addRoute("/", universesView);
addRoute("/collection/:slug", universeView);
// Staré odkazy z doby „universes“ (do V1.1) se přesměrují na novou adresu.
// replace = stará adresa nezůstane v historii (tlačítko Zpět by jinak cyklilo)
const redirect = (path) => () => window.location.replace(`#${path}`);
addRoute("/universe/:slug", (container, { params }) => redirect(`/collection/${params.slug}`)());
addRoute("/film/:id", filmView);
addRoute("/login", loginView);
addRoute("/register", registerView);
addRoute("/profile", profileView);
addRoute("/settings", settingsView);
addRoute("/watchlist", watchlistView);
addRoute("/search", searchView);
addRoute("/coming-soon", comingSoonView);
addRoute("/stats", statsView);
addRoute("/friends", friendsView);
addRoute("/compare/:username", compareView);
addRoute("/u/:username", publicProfileView);
addRoute("/about", aboutView);
addRoute("/help", helpView);
addRoute("/forgot", forgotPasswordView);
addRoute("/reset-password", resetPasswordView);
addRoute("/admin", adminUniversesView);
addRoute("/admin/users", adminUsersView);
addRoute("/admin/words", adminWordsView);
addRoute("/admin/requests", adminRequestsView);
addRoute("/admin/reports", adminReportsView);
addRoute("/admin/activity", adminActivityView);
addRoute("/admin/builder", adminBuilderView);
addRoute("/admin/translations", adminTranslationsView);
addRoute("/requests", requestsView);
addRoute("/favorites", favoritesView);
addRoute("/lists", listsView);
addRoute("/list/:id", listView);
addRoute("/admin/collection/:slug", adminUniverseView);
addRoute("/admin/universe/:slug", (container, { params }) => redirect(`/admin/collection/${params.slug}`)());
setNotFound(notFoundView);

const header = document.getElementById("site-header");
let authPending = true;           // přihlášení se při startu ještě ověřuje (V3.6.4)
let level = null;                 // úroveň přihlášeného uživatele (odznak v hlavičce), viz refreshProgress()
const main = document.getElementById("app");

/** Hlavička: logo, navigace a přihlášený uživatel. */
function renderHeader() {
    const user = getUser();
    const profile = getProfile();
    const path = currentPath();
    const pending = user ? getPendingCount() : 0;     // přijaté žádosti o přátelství
    renderTabbar(user, path, pending);

    const navLink = (href, label, active, extraClass = "") =>
        h("a", { class: `nav__link${active ? " nav__link--active" : ""}${extraClass}`, href }, label);

    mount(header,
        h("div", { class: "header__inner" },
            h("a", { class: "brand", href: "#/", "aria-label": TEXTS.appName },
                h("span", { class: "brand__icon", "aria-hidden": "true" }, "🎬"),
                h("span", { class: "brand__name" }, TEXTS.appName),
            ),
            h("nav", { class: `nav${user && profile?.is_admin ? " nav--admin" : ""}` },
                canInstall()
                    ? h("button", {
                        class: "nav__link nav__button nav__install", type: "button", "aria-label": TEXTS.install,
                        onClick: async () => {
                            if (await promptInstall()) toast(TEXTS.installThanks);
                        },
                    }, "⤓", h("span", { class: "nav__install-text" }, ` ${TEXTS.install}`))
                    : null,
                settingsButton(),
                navLink("#/", TEXTS.navUniverses, path === "/" || path.startsWith("/collection/"), " nav__link--home"),
                h("a", {
                    class: `nav__link nav__search nav__link--tabbar${path === "/search" ? " nav__link--active" : ""}`,
                    href: "#/search",
                    title: TEXTS.searchShortcut,
                    "aria-label": TEXTS.navSearch,
                }, h("span", { class: "search-icon", "aria-hidden": "true" }), h("span", { class: "nav__label" }, TEXTS.navSearch)),
                // Coming soon (V3.3.1) – pro všechny, i nepřihlášené
                h("a", {
                    class: `nav__link nav__soon nav__link--tabbar${path === "/coming-soon" ? " nav__link--active" : ""}`,
                    href: "#/coming-soon",
                    title: TEXTS.navComingSoon,
                    "aria-label": TEXTS.navComingSoon,
                }, h("span", { class: "calendar-icon", "aria-hidden": "true" }), h("span", { class: "nav__label" }, TEXTS.navComingSoon)),
                user
                    ? h("a", {
                        class: `nav__link nav__link--tabbar${path === "/watchlist" ? " nav__link--active" : ""}`,
                        href: "#/watchlist",
                        title: TEXTS.navWatchlist,
                        "aria-label": TEXTS.navWatchlist,
                    }, h("span", { "aria-hidden": "true" }, "★ "), h("span", { class: "nav__label" }, TEXTS.navWatchlist))
                    : null,
                // Požadavky na filmy (V3.5.1) – jen pro přihlášené
                user
                    ? h("a", {
                        class: `nav__link nav__requests${path === "/requests" ? " nav__link--active" : ""}`,
                        href: "#/requests",
                        title: TEXTS.navRequests,
                        "aria-label": TEXTS.navRequests,
                    }, h("span", { class: "request-icon", "aria-hidden": "true" }), h("span", { class: "nav__label" }, TEXTS.navRequests))
                    : null,
                user && profile?.is_admin
                    ? navLink("#/admin", TEXTS.navAdmin, path.startsWith("/admin"))
                    : null,
                user
                    ? [
                        // S nevyřízenou žádostí o přátelství vede nick rovnou na Friends (V3.4.1)
                        h("a", {
                            class: `nav__user nav__link--tabbar${isProfilePath(path) ? " nav__user--active" : ""}`,
                            href: pending > 0 ? "#/friends" : "#/profile",
                            title: pending > 0 ? format("friendsPendingAria", pending) : TEXTS.navProfile,
                        },
                            level ? h("span", { class: "nav__level", title: `${level.title} · ${level.xp} XP` }, String(level.level)) : null,
                            h("span", { class: "nav__nick", "data-badge-user": profile?.username ?? null, "data-badge-compact": "1" }, profile ? `@${profile.username}` : ""),
                            pending > 0 ? h("span", { class: "nav__badge", "aria-hidden": "true" }, String(pending)) : null),
                        // Sign out je od V4.0 v Settings (⚙ → All settings, nebo záložka v profilu)
                    ]
                    : authPending && hasStoredSession()
                        ? null                  // přihlášení se teprve ověřuje – tlačítka by jen problikla
                        : [
                            navLink("#/login", TEXTS.navSignIn, path === "/login", " nav__link--tabbar"),
                            h("a", { class: "btn btn--primary btn--small", href: "#/register" }, TEXTS.navRegister),
                        ],
            ),
        ),
    );
    applyBadges(header);         // odznak Elite u vlastního nicku (V4.4)
}

/** Stránky, které patří k profilu (zvýraznění @nick v hlavičce i Profilu ve spodní liště). */
function isProfilePath(path) {
    return ["/profile", "/stats", "/friends", "/lists", "/favorites", "/settings"].includes(path) || path.startsWith("/compare/");
}

// Spodní lišta na telefonu (V4.1.1) – hlavní místa aplikace na dosah palce; na širší
// obrazovce je schovaná (style.css) a stejné odkazy jsou v hlavičce
const tabbar = h("nav", { class: "tabbar", "aria-label": TEXTS.navMain });
document.body.append(tabbar);

function renderTabbar(user, path, pending) {
    const tab = (href, icon, label, active, extra = null) =>
        h("a", {
            class: `tabbar__item${active ? " tabbar__item--active" : ""}`,
            href,
            "aria-current": active ? "page" : null,
        },
            h("span", { class: `tabbar__icon tabbar__icon--${icon}`, "aria-hidden": "true" }),
            h("span", { class: "tabbar__label" }, label),
            extra);
    mount(tabbar,
        tab("#/", "grid", TEXTS.navUniverses, path === "/" || path.startsWith("/collection/")),
        tab("#/search", "search", TEXTS.navSearch, path === "/search"),
        tab("#/coming-soon", "calendar", TEXTS.navComingSoonShort, path === "/coming-soon"),
        user ? tab("#/watchlist", "star", TEXTS.navWatchlist, path === "/watchlist") : null,
        user
            ? tab(pending > 0 ? "#/friends" : "#/profile", "user", TEXTS.navProfile, isProfilePath(path),
                pending > 0
                    ? h("span", { class: "tabbar__badge", "aria-label": format("friendsPendingAria", pending) }, String(pending))
                    : level ? h("span", { class: "tabbar__level", "aria-hidden": "true" }, String(level.level)) : null)
            : authPending && hasStoredSession()
                ? null
                : tab("#/login", "user", TEXTS.navSignIn, path === "/login"));
}

/** Kulaté tlačítko ⚙ – okno se vzhledem (V4.0, dřív přepínač ☀ / ☾). Okno se načte až po kliknutí. */
function settingsButton() {
    return h("button", {
        class: "theme-toggle settings-toggle",
        type: "button",
        title: TEXTS.navSettings,
        "aria-label": TEXTS.navSettings,
        "aria-haspopup": "dialog",
        onClick: async () => {
            const { openAppearancePanel } = await import("./views/appearance.js");
            openAppearancePanel();
        },
    }, h("span", { class: "gear-icon", "aria-hidden": "true" }));
}

/** Reakce na přihlášení / odhlášení: překreslit hlavičku a obrazovku. */
let lastUserId;
let routerStarted = false;

onAuthChange(({ user, profile }) => {
    renderHeader();
    if (!routerStarted) return;

    const userId = user?.id ?? null;
    if (userId === lastUserId) return;   // jen obnova tokenu nebo načtení profilu
    const signedInNow = userId !== null && lastUserId === null;
    lastUserId = userId;
    resetPerks();                  // výhody za úroveň patří jinému (nebo žádnému) uživateli (V4.4)
    invalidateProgress();          // postup patří jinému (nebo žádnému) uživateli
    if (!userId) {
        level = null;              // po odhlášení zmizí odznak úrovně
        resetFriends();            // i odznak žádostí o přátelství
    }

    if (signedInNow) {
        whenIdle(() => syncAccountLanguage(user), 2500);
        refreshProgress({ announce: false });
        refreshPendingCount();
        // Uživatel z Google má zatím automatický nickname → nabídnout volbu vlastního
        if (hasGeneratedUsername()) {
            navigate("/settings");
            return;
        }
        toast(format("welcome", profile?.username ?? ""));
        const path = currentPath();
        if (path === "/login" || path === "/register") {
            navigate("/");
            return;
        }
    }
    render();
});

// Hlavička se zvýrazněním aktuální sekce i po přechodu na jinou stránku
document.addEventListener("route-rendered", renderHeader);
// Změna počtu žádostí o přátelství → odznak v hlavičce (V3.4.1)
document.addEventListener("friends-changed", renderHeader);

// Žádosti o přátelství se kontrolují při přechodu mezi stránkami – nejvýš jednou za minutu
let friendsCheckedAt = 0;
document.addEventListener("route-rendered", () => {
    if (!getUser() || Date.now() - friendsCheckedAt < 60_000 || currentPath() === "/friends") return;
    friendsCheckedAt = Date.now();
    whenIdle(refreshPendingCount, 500);
});

// Odznaky u nicků (V4.4): kdekoli na stránce stačí data-badge-user – nové nicky se dozdobí samy
let badgeTimer = 0;
new MutationObserver(() => {
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => applyBadges(main), 80);
}).observe(main, { childList: true, subtree: true });

// Průvodce pro nováčky (V4.3.4): prohlídka přehledu při první návštěvě, prohlídka tlačítek u filmů
// při prvním otevření kolekce. Kód prohlídky se načte, jen když se opravdu má ukázat.
document.addEventListener("route-rendered", () => {
    const name = tourFor(currentPath(), Boolean(getUser()), loadSeen());
    if (!name) return;
    setTimeout(() => {
        import("./views/guide.js").then(({ startTour }) => startTour(name)).catch(() => { });
    }, 700);
});

// Aplikace na plochu: service worker, tlačítko Install, stav připojení
initPwa();
onInstallChange(() => {
    renderHeader();
    if (currentPath() === "/settings") render();
});
onUpdateAvailable(() => toast(TEXTS.updateAvailable, "info", {
    label: TEXTS.updateReload,
    onClick: () => window.location.reload(),
}));
window.addEventListener("offline", () => toast(TEXTS.offline, "error"));
window.addEventListener("online", () => toast(TEXTS.online));

// Achievementy a úroveň (XP): spočítají se po přihlášení a po každé změně
// zhlédnutí (s malým zpožděním, ať se víc kliknutí spojí do jedné kontroly)
let progressTimer = null;

async function refreshProgress({ announce }) {
    const user = getUser();
    if (!user) return;
    try {
        const { result, fresh } = await refreshAchievements(user.id);
        if (announce) {
            for (const key of fresh) toast(achievementMessage(key, result), "achievement");
            if (level && result.level.level > level.level) {
                toast(format("levelUp", result.level.level, result.level.title), "achievement");
            }
        }
        level = result.level;
        renderHeader();
    } catch (error) {
        console.warn("Progress check failed", error);
    }
}

/** Spustí úlohu po `delay` ms, až bude prohlížeč volný (bez requestIdleCallback hned po delay). */
function whenIdle(task, delay) {
    setTimeout(() => {
        if ("requestIdleCallback" in window) window.requestIdleCallback(task, { timeout: 3000 });
        else task();
    }, delay);
}

function scheduleProgressCheck() {
    clearTimeout(progressTimer);
    progressTimer = setTimeout(() => refreshProgress({ announce: true }), 1200);
}

/** Text oznámení podle klíče („collector:50“, „fan-horror:3“, „complete:mcu“). */
function achievementMessage(key, result) {
    if (key.startsWith("complete:")) {
        const done = result.completed.find((c) => `complete:${c.universe.slug}` === key);
        return format("achievementCollectionDone", done?.universe.name ?? key.slice(9));
    }
    const [cardKey, threshold] = key.split(":");
    const card = result.cards.find((c) => c.key === cardKey);
    const names = {
        first: TEXTS.achFirstName, collector: TEXTS.achCollectorName, "screen-time": TEXTS.achScreenTimeName,
        marathon: TEXTS.achMarathonName, rewatcher: TEXTS.achRewatcherName, completionist: TEXTS.achCompletionistName,
        pathfinder: TEXTS.achPathfinderName, auteur: TEXTS.achAuteurName, starstruck: TEXTS.achStarstruckName,
    };
    const name = cardKey.startsWith("fan-") ? format("achFanName", card?.category?.name ?? "") : names[cardKey] ?? cardKey;
    const index = card?.tiers.findIndex((t) => String(t.threshold) === threshold) ?? -1;
    const label = card ? tierLabel(index, card.tiers.length) : null;
    return format("achievementUnlocked", label ? `${name} (${label})` : name);
}

document.addEventListener("watches-changed", scheduleProgressCheck);

/**
 * Návrat z odkazu v e-mailu (V2.4): hláška a případně přihlášení.
 * Potvrzení funguje automaticky jen v prohlížeči, kde proběhla registrace (PKCE);
 * jinde je e-mail potvrzený, ale uživatel se musí přihlásit sám.
 */
async function handleAuthRedirect() {
    const result = authRedirectResult();
    // Událost PASSWORD_RECOVERY přichází s malým zpožděním po startu – počkat na ni
    if (result) await new Promise((resolve) => setTimeout(resolve, 0));

    // Obnova hesla (V2.5): přihlášený díky odkazu → rovnou formulář pro nové heslo
    if (isRecoverySession() || (result?.type === "recovery" && getUser())) {
        window.history.replaceState(window.history.state, "", window.location.pathname + "#/reset-password");
        return;
    }
    if (!result) return;

    // Uklidit adresu: ?code= / ?error= pryč, chyba v # by router četl jako stránku
    const hash = /^#(error|message)/.test(window.location.hash) ? "#/" : window.location.hash;
    window.history.replaceState(window.history.state, "", window.location.pathname + hash);

    if (result.type === "recovery") {
        // Odkaz z jiného prohlížeče – PKCE kód se tu vyměnit nedá
        toast(TEXTS.resetOtherBrowser, "error");
        window.location.hash = "/forgot";
    } else if (result.type === "email-changed") {
        // Odkaz z jiného prohlížeče: tady může být ještě relace se starou adresou
        if (getUser()) await refreshAccount();
        toast(TEXTS.emailChanged, "achievement");
        window.location.hash = getUser() ? "/settings" : "/login";
    } else if (result.type === "email-change-half") {
        toast(TEXTS.emailChangeHalf);
    } else if (result.type === "email-confirmed") {
        if (getUser()) {
            toast(TEXTS.emailConfirmedWelcome, "achievement");
        } else {
            toast(TEXTS.emailConfirmedSignIn);
            window.location.hash = "/login";
        }
    } else if (result.type === "error") {
        const expired = /expired|invalid|otp/i.test(`${result.code} ${result.message}`);
        if (result.recovery) {
            toast(expired ? TEXTS.resetLinkExpired : format("authLinkError", result.message || result.code), "error");
            window.location.hash = "/forgot";
        } else if (result.emailChange) {
            toast(expired ? TEXTS.emailChangeExpired : format("authLinkError", result.message || result.code), "error");
            window.location.hash = getUser() ? "/settings" : "/login";
        } else {
            toast(expired ? TEXTS.authLinkExpired : format("authLinkError", result.message || result.code), "error");
            if (!getUser()) window.location.hash = "/login";
        }
    }
}

// Klávesa „/“ kdekoli (mimo pole pro psaní) otevře hledání
document.addEventListener("keydown", (event) => {
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    if (target instanceof HTMLElement
        && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
    event.preventDefault();
    const field = document.querySelector(".search-box__input");
    if (field) field.focus(); else navigate("/search");
});

// Statické texty v index.html (patička) v jazyce aplikace (V4.2.2): data-text = klíč textu
document.querySelectorAll("[data-text]").forEach((element) => {
    element.textContent = TEXTS[element.dataset.text] ?? element.textContent;
});
document.querySelectorAll("[data-text-aria]").forEach((element) => {
    element.setAttribute("aria-label", TEXTS[element.dataset.textAria] ?? element.getAttribute("aria-label"));
});

// Verze a měsíc poslední aktualizace v patičce
const versionLabel = document.getElementById("app-version");
if (versionLabel) {
    versionLabel.textContent = APP_VERSION;
    // Název měsíce až po vykreslení – formátování data na telefonu zdrželo start o desetinu vteřiny (V4.11)
    whenIdle(() => { versionLabel.textContent = `${APP_VERSION} · ${monthYear(APP_UPDATED)}`; }, 1500);
}

// Start
renderHeader();
await initAuth();
authPending = false;
lastUserId = getUser()?.id ?? null;
routerStarted = true;
await handleAuthRedirect();
// Achievementy a level se spočítají až po prvním vykreslení, ve chvíli, kdy je
// prohlížeč volný – nezdržují start ani první interakci (V2.1.1)
if (getUser()) whenIdle(() => refreshProgress({ announce: false }), 2500);
// Katalog do prohlížeče pro příští návštěvu (V4.11) – až po vykreslení, ať první návštěvu nezdržuje
whenIdle(saveCatalog, 4000);
// Jazyk e-mailů u účtu (V4.4.6.2) – po změně v Settings a u starších účtů bez jazyka
if (getUser()) whenIdle(() => syncAccountLanguage(getUser()), 2500);
if (getUser() && hasGeneratedUsername() && !isRecoverySession()) {
    window.location.hash = "/settings";
}
await startRouter(main);
