// ─────────────────────────────────────────────────────────────────────────────
// cathermanCore.js: helpers with no knowledge of any particular app.
// Needs jQuery (and Bootstrap for the alerts, TinyMCE for the editor helpers) at call time.
// Load it before the app's own script:
//   <script src="~/_content/CathermanCore.Web/cathermanCore.js" asp-append-version="true"></script>
// ─────────────────────────────────────────────────────────────────────────────

function filterInPlace(array, callbackFn) {
    let writeIndex = 0; // Index for where to write elements that pass the filter
    for (let readIndex = 0; readIndex < array.length; readIndex++) {
        if (callbackFn(array[readIndex], readIndex, array)) {
            array[writeIndex] = array[readIndex];
            writeIndex++;
        }
    }
    // Truncate the array to remove elements that did not pass the filter
    array.length = writeIndex;
}

Object.defineProperty(String.prototype, 'capitalize', {
    value: function () {
        return String(this).replace(/\b\w/g, char => char.toUpperCase());
    },
    enumerable: false // Keeps it hidden during loops
});

// Used to avoid the warning for putting JSON data into javascript with a Razor call to serialize data
function set(value) { return value; }

// Used by the modal tag helpers (CathermanCore.Web) to stack on top of whatever is already showing
function getTopZIndex() {
    let max = 0;
    for (const element of document.body.querySelectorAll('*')) {
        const zIndex = parseFloat(window.getComputedStyle(element).zIndex);
        if (zIndex > max) // false for NaN, which is what "auto" parses to
            max = zIndex;
    }
    return max;
}

function getTinyMceValue(id) {
    try {
        return tinymce.get(id)?.getContent(); // undefined (not '') when there is no editor, so .val() leaves the textarea alone
    }
    catch {
        return '';
    }
}

// Posts to a Razor Pages handler with the antiforgery token that the page's form provides
function postWithToken(url) {
    return $.ajax({
        url: url,
        type: 'POST',
        headers: {
            "RequestVerificationToken": $('input[name="__RequestVerificationToken"]').val(),
            'Content-Type': 'application/x-www-form-urlencoded'
        }
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Floating alerts
// ─────────────────────────────────────────────────────────────────────────────

//generated with chatGPT https://chatgpt.com/c/68ffb7f6-3774-8333-8d6a-6af1abd1fc7a
// Returns the alert so the caller can take it down with hideFloatingAlert. A timeout of 0 keeps it up until then.
function showFloatingAlert(message, type = 'success', timeout = 4000) {
    const alertId = 'floating-alert-' + Date.now();

    // Create the alert element (detached from any container)
    const $alert = $(`
    <div id="${alertId}"
            class="alert alert-${type} floating-alert alert-dismissible fade show shadow-lg"
            role="alert"
            style="
            position: fixed;
            top: ${(document.querySelectorAll('.floating-alert').length * 70) + 20}px;
            left: 50%;
            transform: translateX(-50%);
            z-index: 2000;
            min-width: 300px;
            max-width: 600px;
            text-align: center;
            opacity: 0;
            transition: opacity 0.5s ease;
            ">
        <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>
    </div>
    `);

    // prepend, not .text(): .text() would replace the close button along with everything else
    $alert.prepend(document.createTextNode(message));

    // Append directly to the <body>
    $('body').append($alert);

    // Wait one tick to trigger the CSS transition
    requestAnimationFrame(() => {
        $alert.css('opacity', '1');
    });

    // Auto-dismiss after a few seconds, unless the mouse is over it
    if (timeout > 0) {
        const startDismissTimer = () => setTimeout(() => hideFloatingAlert($alert, true), timeout);

        let dismissTimer = startDismissTimer();

        $alert.on('mouseenter', () => clearTimeout(dismissTimer));
        $alert.on('mouseleave', () => {
            clearTimeout(dismissTimer);
            dismissTimer = startDismissTimer();
        });
    }

    return $alert;
}

// Takes down an alert that showFloatingAlert returned: straight away, or with a fade. Safe to call more than once.
function hideFloatingAlert($alert, fade = false) {
    if (!$alert || !$alert.length)
        return;

    if (!fade) {
        $alert.remove();
        return;
    }

    $alert.css('opacity', '0');
    setTimeout(() => $alert.remove(), 500); // match the fade duration
}

// ─────────────────────────────────────────────────────────────────────────────
// Images pasted into TinyMCE
// ─────────────────────────────────────────────────────────────────────────────

const maxImageDimension = 1200;     // px, longest side
const maxImageBytes = 600 * 1024;   // base64 adds about a third. Keep the result under whatever the server accepts (BibleWork: HtmlService's 1,000,000 characters)

// Shrinks an image blob to a JPEG data URI. Re-encoding through a canvas also drops the EXIF data.
function resizeImageBlob(blob) {
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(blob);
        const img = new Image();

        img.onload = () => {
            URL.revokeObjectURL(objectUrl);

            const scale = Math.min(1, maxImageDimension / Math.max(img.naturalWidth, img.naturalHeight));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.naturalWidth * scale);
            canvas.height = Math.round(img.naturalHeight * scale);

            const context = canvas.getContext('2d');
            context.fillStyle = '#ffffff';          // JPEG has no transparency
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(img, 0, 0, canvas.width, canvas.height);

            for (const quality of [0.85, 0.7, 0.55]) {
                const dataUrl = canvas.toDataURL('image/jpeg', quality);
                if (dataUrl.length * 0.75 <= maxImageBytes) {
                    resolve({ dataUrl, width: canvas.width, height: canvas.height });
                    return;
                }
            }
            reject({ message: 'That image is too large, even after attempting to shrink it. Please use a smaller one.', remove: true });
        };

        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject({ message: 'That file could not be read as an image.', remove: true });
        };

        img.src = objectUrl;
    });
}

// ── Loading animation ─────────────────────────────────────────────────────────────────────────────────────────
// A book that opens and turns its pages while the next page loads or something is being saved. Its markup and styles
// are built here, so every page that loads this file has it without any change to a layout. It is drawn with CSS only:
// no images, no libraries, nothing to license.
//
//   showLoading(message, delay)   shows it after delay ms (250 unless given), so a quick change of page never flashes it.
//                                 A delay of 0 shows it at once.
//   hideLoading()                 hides it, or cancels it if its delay has not passed yet.
//
// It shows by itself when the page is about to change (a link, a form post, a script setting window.location) and while a
// jQuery ajax request that is not a GET is running. A link or form can opt out with data-no-loading, or change the text
// with data-loading-message="...". Esc hides it.
// This animation and code was generated with Claude https://www.anthropic.com/
(() => {
    const SHOW_DELAY = 250;
    const GIVE_UP_AFTER = 60000; // a page change that never happens (a cancelled one, say) must not leave the page covered

    let overlay = null;
    let showTimer = null;
    let giveUpTimer = null;
    let pendingRequests = 0; // jQuery ajax requests that are not a GET and are still running
    let pageIsChanging = false;

    const css = `
        .cc-loading {
            position: fixed;
            inset: 0;
            z-index: 2147483000;
            display: none;
            align-items: center;
            justify-content: center;
            background: rgba(250, 235, 215, .9);
            backdrop-filter: blur(2px);
            cursor: progress;
        }
        .cc-loading.cc-show {
            display: flex;
            animation: cc-fade-in .2s ease-out;
        }
        .cc-loading-content {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 28px;
        }
        .cc-loading-text {
            font: 600 1rem/1.2 system-ui, -apple-system, "Segoe UI", sans-serif;
            letter-spacing: .04em;
            color: #5b3a1e;
        }

        /* The book: 140 x 92. The right half is the page stack, the left half is where the turned pages land. */
        .cc-book {
            position: relative;
            width: 140px;
            height: 92px;
            perspective: 800px;
        }
        .cc-book > * {
            position: absolute;
            top: 0;
            height: 100%;
        }
        .cc-book::before { /* the spine */
            content: "";
            position: absolute;
            left: calc(50% - 1px);
            top: 0;
            width: 2px;
            height: 100%;
            background: rgba(60, 35, 10, .35);
            z-index: 7;
        }
        .cc-book::after { /* the shadow under the book */
            content: "";
            position: absolute;
            left: 8%;
            right: 8%;
            bottom: -16px;
            height: 8px;
            border-radius: 50%;
            background: rgba(60, 35, 10, .25);
            filter: blur(4px);
        }

        .cc-book .cc-paper {
            background-color: #fffaf0;
            background-image: repeating-linear-gradient(to bottom, transparent 0 9px, rgba(120, 90, 60, .28) 9px 10px);
            background-size: calc(100% - 20px) calc(100% - 20px);
            background-position: center;
            background-repeat: no-repeat;
        }
        .cc-book .cc-paper-right {
            left: 50%;
            width: 50%;
            border-radius: 0 3px 3px 0;
            box-shadow: inset 8px 0 8px -8px rgba(0, 0, 0, .35);
            z-index: 2;
        }
        .cc-book .cc-paper-left {
            left: 0;
            width: 50%;
            border-radius: 3px 0 0 3px;
            box-shadow: inset -8px 0 8px -8px rgba(0, 0, 0, .35);
            z-index: 3;
            animation: cc-fade-in .25s ease-out .45s both; /* appears as the cover swings past */
        }

        .cc-book .cc-cover-back,
        .cc-book .cc-cover-front {
            left: 50%;
            width: calc(50% + 6px);
            top: -5px;
            height: calc(100% + 10px);
            background: #7b4a26;
            border-radius: 0 6px 6px 0;
        }
        .cc-book .cc-cover-back {
            box-shadow: 0 4px 10px rgba(60, 35, 10, .35);
            z-index: 1;
        }
        .cc-book .cc-cover-front {
            transform-origin: left center;
            box-shadow: inset 3px 0 0 rgba(0, 0, 0, .2);
            z-index: 10;
            /* It swings open once, and drops behind the paper when it passes the upright */
            animation: cc-cover-open .9s cubic-bezier(.5, 0, .3, 1) forwards,
                       cc-cover-layer .9s step-end forwards;
        }
        .cc-book .cc-cover-front::after { /* a label on the cover */
            content: "";
            position: absolute;
            left: 20%;
            right: 20%;
            top: 26%;
            height: 22%;
            border: 2px solid rgba(255, 240, 210, .55);
            border-radius: 2px;
        }

        .cc-book .cc-page {
            left: 50%;
            width: 50%;
            border-radius: 0 3px 3px 0;
            box-shadow: inset 8px 0 8px -8px rgba(0, 0, 0, .35);
            transform-origin: left center;
            animation: cc-flip 2.7s infinite both;
        }
        .cc-book .cc-page-1 { z-index: 6; animation-delay: .95s; }
        .cc-book .cc-page-2 { z-index: 5; animation-delay: 1.4s; }
        .cc-book .cc-page-3 { z-index: 4; animation-delay: 1.85s; }

        @keyframes cc-fade-in {
            from { opacity: 0; }
            to   { opacity: 1; }
        }
        @keyframes cc-cover-open {
            from { transform: rotateY(0deg); }
            to   { transform: rotateY(-180deg); }
        }
        @keyframes cc-cover-layer {
            from { z-index: 10; }
            50%  { z-index: 1; }
            to   { z-index: 1; }
        }
        @keyframes cc-flip {
            0%   { transform: rotateY(0deg);    opacity: 1; filter: brightness(1);  animation-timing-function: ease-in; }
            20%  { transform: rotateY(-90deg);  opacity: 1; filter: brightness(.8); animation-timing-function: ease-out; }
            40%  { transform: rotateY(-180deg); opacity: 1; filter: brightness(1);  animation-timing-function: linear; }
            85%  { transform: rotateY(-180deg); opacity: 1; }
            100% { transform: rotateY(-180deg); opacity: 0; }
        }
        @keyframes cc-pulse {
            50% { opacity: .55; }
        }

        @media (prefers-reduced-motion: reduce) {
            .cc-loading.cc-show,
            .cc-book * {
                animation: none !important;
            }
            .cc-book {
                animation: cc-pulse 1.6s ease-in-out infinite; /* a closed book that fades in and out, nothing turns */
            }
        }`;

    const markup = `
        <div class="cc-loading-content">
            <div class="cc-book" aria-hidden="true">
                <div class="cc-cover-back"></div>
                <div class="cc-paper cc-paper-right"></div>
                <div class="cc-paper cc-paper-left"></div>
                <div class="cc-paper cc-page cc-page-1"></div>
                <div class="cc-paper cc-page cc-page-2"></div>
                <div class="cc-paper cc-page cc-page-3"></div>
                <div class="cc-cover-front"></div>
            </div>
            <div class="cc-loading-text"></div>
        </div>`;

    function build() {
        if (overlay)
            return;

        const style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);

        overlay = document.createElement('div');
        overlay.className = 'cc-loading';
        overlay.setAttribute('role', 'status');
        overlay.setAttribute('aria-live', 'polite');
        overlay.innerHTML = markup;
        document.body.appendChild(overlay);
    }

    window.showLoading = function showLoading(message = 'Loading...', delay = SHOW_DELAY) {
        if (!document.body)
            return;

        build();
        overlay.querySelector('.cc-loading-text').textContent = message;

        clearTimeout(showTimer);
        clearTimeout(giveUpTimer);

        const show = () => {
            overlay.classList.add('cc-show');
            giveUpTimer = setTimeout(window.hideLoading, GIVE_UP_AFTER);
        };

        if (delay > 0)
            showTimer = setTimeout(show, delay);
        else
            show();
    };

    window.hideLoading = function hideLoading() {
        clearTimeout(showTimer);
        clearTimeout(giveUpTimer);
        pageIsChanging = false;
        overlay?.classList.remove('cc-show');
    };

    // The page is not about to change when the user is about to be asked whether to leave it: they may stay, and
    // there would be no event to tell us. askToSaveChanges is declared by the page's head, not by this file.
    function userWillBeAsked() {
        return typeof askToSaveChanges !== 'undefined' && !!askToSaveChanges;
    }

    function isPageChange(link) {
        const href = link.getAttribute('href') || '';

        if (href.startsWith('#') || link.hasAttribute('data-no-loading') || link.hasAttribute('download'))
            return false;
        if (link.hasAttribute('data-bs-toggle') || link.hasAttribute('data-bs-dismiss'))
            return false;
        if (link.target && link.target !== '_self')
            return false;

        return /^https?:$/.test(link.protocol); // not mailto:, tel: or javascript:
    }

    // A link. Browsers other than Chrome and Firefox do not always fire beforeunload, so a click shows it too.
    document.addEventListener('click', e => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
            return;

        const link = e.target.closest?.('a[href]');
        if (!link)
            return;

        // After the page's own handlers have run: one that opens a modal, say, has taken over the click
        setTimeout(() => {
            if (e.defaultPrevented || !isPageChange(link) || userWillBeAsked())
                return;

            pageIsChanging = true;
            window.showLoading(link.dataset.loadingMessage || 'Loading...');
        }, 0);
    });

    // Anything that is about to leave the page: a link, a form post, window.location = ..., location.reload()
    window.addEventListener('beforeunload', () => {
        if (userWillBeAsked())
            return;

        pageIsChanging = true;
        window.showLoading('Loading...');
    });

    // The page came back from the back-forward cache, so it is not loading anything
    window.addEventListener('pageshow', e => {
        if (e.persisted) {
            pendingRequests = 0;
            window.hideLoading();
        }
    });

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape')
            window.hideLoading();
    });

    // A form, and $('form').submit() as well: jQuery does not tell a plain event listener about that one
    const jq = window.jQuery || window.$;
    if (jq) {
        jq(document).on('submit', 'form', function (e) {
            const form = this;

            // After the page's own handlers have run: validation cancels the submit
            setTimeout(() => {
                if (e.isDefaultPrevented() || form.hasAttribute('data-no-loading') || (form.target && form.target !== '_self') || userWillBeAsked())
                    return;

                const isPost = (form.method || 'get').toLowerCase() === 'post';
                pageIsChanging = true;
                window.showLoading(form.dataset.loadingMessage || (isPost ? 'Saving...' : 'Loading...'));
            }, 0);
        });

        // jQuery ajax requests that change something. A GET only reads, so it never covers the page.
        const changesSomething = settings => (settings?.type || 'GET').toUpperCase() !== 'GET';

        jq(document).ajaxSend((e, xhr, settings) => {
            if (!changesSomething(settings))
                return;

            pendingRequests++;
            window.showLoading('Working...');
        });

        jq(document).ajaxComplete((e, xhr, settings) => {
            if (!changesSomething(settings))
                return;

            pendingRequests = Math.max(0, pendingRequests - 1);

            // A request that is followed by window.location.reload() must keep the page covered until it has changed
            if (pendingRequests === 0 && !pageIsChanging)
                window.hideLoading();
        });
    }
})();
