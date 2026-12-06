// ============================================
// RELEASE CATALOG - Search & Pagination
// ============================================
(function() {
    const perPage = 20;
    let currentPage = 1;
    let allReleases = [];
    let filteredReleases = [];
    let totalPages = 1;
    let searchQuery = '';

    // Repair UTF-8 text that was mistakenly decoded as Windows-1252/Latin-1.
    function repairMojibake(value) {
        if (typeof value !== 'string' || !/[ÃÂâð]/.test(value)) return value;

        const cp1252 = {
            0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84,
            0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88,
            0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C,
            0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93,
            0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
            0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B,
            0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F
        };

        try {
            const bytes = [];
            for (const character of value) {
                const code = character.codePointAt(0);
                if (code <= 0xFF) bytes.push(code);
                else if (cp1252[code] !== undefined) bytes.push(cp1252[code]);
                else return value;
            }
            const repaired = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
            return repaired || value;
        } catch (error) {
            return value;
        }
    }

    // Release ribbons use the label's South African calendar date.
    const getSouthAfricanToday = () => {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Africa/Johannesburg',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(new Date());
        const part = type => parts.find(item => item.type === type).value;
        return new Date(Date.UTC(
            Number(part('year')),
            Number(part('month')) - 1,
            Number(part('day'))
        ));
    };

    const getReleaseRibbon = (releaseDate, today) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate || '')) return null;
        const [year, month, day] = releaseDate.split('-').map(Number);
        const date = new Date(Date.UTC(year, month - 1, day));
        if (date.getUTCFullYear() !== year ||
            date.getUTCMonth() !== month - 1 ||
            date.getUTCDate() !== day) return null;

        const daysUntilRelease = Math.round((date - today) / 86400000);
        // PRE-ORDER remains visible for every future release, regardless of lead time.
        if (daysUntilRelease > 0) return 'pre-order';
        // PROMO starts on release_date and continues for the following 14 days.
        if (daysUntilRelease >= -14) return 'promo';
        return null;
    };

    function getPageFromURL() {
        const params = new URLSearchParams(window.location.search);
        return parseInt(params.get('page')) || 1;
    }

    function updateURL(page) {
        const url = new URL(window.location);
        if (page === 1) {
            url.searchParams.delete('page');
        } else {
            url.searchParams.set('page', page);
        }
        window.history.pushState({}, '', url);
    }

    async function initCatalog() {
        try {
            // The releases catalog is driven directly by the Releases D1 database.
            // Store links are optional metadata and must never hide a release.
            const releasesRes = await fetch('/api/releases');
            if (!releasesRes.ok) {
                throw new Error('Could not fetch the D1 release catalogue (HTTP ' + releasesRes.status + ')');
            }

            const allReleasesData = await releasesRes.json();
            if (!Array.isArray(allReleasesData)) {
                throw new Error('Invalid D1 release catalogue: expected an array');
            }

            allReleases = allReleasesData.filter(function(rel) {
                return rel && typeof rel.cat === 'string' &&
                       typeof rel.artist === 'string' &&
                       typeof rel.title === 'string';
            });

            console.log('📄 Showing all ' + allReleases.length + ' releases from D1');
            
            // Sort by catalog number (newest first)
            allReleases.sort(function(a, b) {
                return b.cat.localeCompare(a.cat);
            });
            
            filteredReleases = [...allReleases];
            
            // Get page from URL
            currentPage = getPageFromURL();
            
            // Build the grid
            buildGrid();
            
            // Setup search
            const searchInput = document.getElementById('search-input');
            if (searchInput) {
                searchInput.addEventListener('input', function() {
                    searchQuery = this.value.trim().toLowerCase();
                    currentPage = 1;
                    updateURL(currentPage);
                    buildGrid();
                });
            }
            
            // Setup page selector
            const pageSelect = document.getElementById('page-select');
            if (pageSelect) {
                pageSelect.addEventListener('change', function() {
                    currentPage = parseInt(this.value);
                    updateURL(currentPage);
                    buildGrid();
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                });
            }
            
            // Delegate pagination clicks so dynamically generated page buttons keep working.
            var pagination = document.getElementById('pagination');
            if (pagination) {
                pagination.addEventListener('click', function(event) {
                    var target = event.target.closest('[data-page-action], .page-num');
                    if (!target || !pagination.contains(target)) return;

                    var page;
                    if (target.hasAttribute('data-page-action')) {
                        if (target.getAttribute('data-page-action') === 'prev') {
                            page = currentPage - 1;
                        } else if (target.getAttribute('data-page-action') === 'next') {
                            page = currentPage + 1;
                        }
                    } else {
                        page = parseInt(target.getAttribute('data-page'), 10);
                    }

                    if (page && page >= 1 && page <= totalPages && page !== currentPage) {
                        currentPage = page;
                        updateURL(currentPage);
                        buildGrid();
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                });
            }
            
            // Handle back/forward buttons
            window.addEventListener('popstate', function() {
                currentPage = getPageFromURL();
                buildGrid();
            });
            
        } catch (err) {
            console.error('Failed to load releases:', err);
            const grid = document.getElementById('grid');
            if (grid) {
                grid.innerHTML = '<p style="color:#fff;text-align:center;padding:40px;">Failed to load releases. Please try again later.</p>';
            }
        }
    }

    function buildGrid() {
        // Filter based on search
        if (searchQuery) {
            filteredReleases = allReleases.filter(function(rel) {
                return rel.artist.toLowerCase().indexOf(searchQuery) !== -1 ||
                       rel.title.toLowerCase().indexOf(searchQuery) !== -1 ||
                       rel.cat.toLowerCase().indexOf(searchQuery) !== -1;
            });
        } else {
            filteredReleases = [...allReleases];
        }
        
        var totalItems = filteredReleases.length;
        totalPages = Math.ceil(totalItems / perPage);
        if (totalPages === 0) totalPages = 1;
        
        // Clamp current page
        if (currentPage > totalPages) currentPage = totalPages;
        if (currentPage < 1) currentPage = 1;
        
        // Calculate start and end
        var start = (currentPage - 1) * perPage;
        var end = Math.min(start + perPage, totalItems);
        
        // Get the grid element
        var grid = document.getElementById('grid');
        if (!grid) return;
        
        // Clear grid
        grid.innerHTML = '';
        
        // Show "no results" message
        if (totalItems === 0) {
            grid.innerHTML = '<p style="color:#fff;text-align:center;padding:40px;font-family:Roboto,Arial,sans-serif;">No releases found</p>';
            updatePaginationControls();
            return;
        }
        
        // Build tiles for current page
        for (var i = start; i < end; i++) {
            var rel = filteredReleases[i];
            
            // Create link wrapper
            var link = document.createElement('a');
            link.href = '/releases/' + rel.cat + '/';
            link.className = 'tile';
            link.style.position = 'relative';
            link.style.display = 'flex';
            link.style.flexDirection = 'column';
            link.style.textDecoration = 'none';
            link.style.color = 'inherit';
            link.style.border = '2px solid #2a2a2a';
            link.style.padding = '10px';
            link.style.background = '#111';
            link.style.borderRadius = '8px';
            link.style.transition = 'border-color 0.3s, transform 0.3s';
            link.style.aspectRatio = '3/4';
            link.style.overflow = 'hidden';
            link.style.cursor = 'pointer';
            
            // Hover styles via CSS
            link.onmouseenter = function() {
                this.style.borderColor = '#e4de69';
                this.style.transform = 'translateY(-4px)';
            };
            link.onmouseleave = function() {
                this.style.borderColor = '#2a2a2a';
                this.style.transform = 'translateY(0)';
            };
            
            // Artwork wrapper keeps ribbons and the Traxsource mark confined to the image.
            const artwork = document.createElement('div');
            artwork.className = 'tile-art-frame';
            artwork.style.position = 'relative';
            artwork.style.containerType = 'inline-size';
            artwork.style.width = '100%';
            artwork.style.flexShrink = '0';
            artwork.style.overflow = 'hidden';
            artwork.style.borderRadius = '4px';

            // Image
            var img = document.createElement('img');
            img.src = rel.artwork_url || ('https://cdn.hyperproduction.co.za/artworks/' + rel.cat + '.png');
            img.onerror = function() { this.src = 'https://hyperproduction.co.za/placeholder.png'; };
            img.style.width = '100%';
            img.style.height = 'auto';
            img.style.display = 'block';
            img.style.borderRadius = '4px';
            img.style.flexShrink = '0';
            artwork.appendChild(img);

            const ribbonType = getReleaseRibbon(rel.release_date, getSouthAfricanToday());
            if (ribbonType) {
                const ribbonLabel = ribbonType === 'pre-order' ? 'PRE-ORDER' : 'PROMO';
                const ribbon = document.createElement('span');
                ribbon.className = 'release-ribbon release-ribbon--' + ribbonType;
                ribbon.textContent = ribbonLabel;
                ribbon.setAttribute('aria-label', ribbonLabel);
                artwork.appendChild(ribbon);

                const traxsourceIcon = document.createElement('span');
                traxsourceIcon.className = 'release-traxsource-icon';
                traxsourceIcon.setAttribute('aria-label', 'Traxsource');
                traxsourceIcon.setAttribute('role', 'img');
                artwork.appendChild(traxsourceIcon);
            }

            // Info
            var info = document.createElement('div');
            info.className = 'tile-info';
            info.style.marginTop = '8px';
            info.style.lineHeight = '1.3';
            info.style.flex = '1';
            info.style.display = 'flex';
            info.style.flexDirection = 'column';
            info.style.justifyContent = 'flex-start';
            info.style.overflow = 'hidden';
            info.style.minHeight = '0';
            var artistText = document.createElement('p');
            artistText.className = 'artist';
            artistText.style.cssText = 'font-weight:700;margin:0;font-size:14px;color:#e4de69;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
            artistText.textContent = repairMojibake(rel.artist);

            var titleText = document.createElement('p');
            titleText.className = 'title';
            titleText.style.cssText = 'margin:0;font-size:12px;color:#ccc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
            titleText.textContent = repairMojibake(rel.title);

            info.appendChild(artistText);
            info.appendChild(titleText);
            
            link.appendChild(artwork);
            link.appendChild(info);
            
            // Animation
            link.style.opacity = '0';
            link.style.transform = 'translateY(15px)';
            link.style.transition = 'opacity 0.4s ease, transform 0.4s ease';
            
            grid.appendChild(link);
            
            // Staggered fade-in
            (function(el, idx) {
                setTimeout(function() {
                    el.style.opacity = '1';
                    el.style.transform = 'translateY(0)';
                }, 30 + ((idx - start) * 60));
            })(link, i);
        }
        
        updatePaginationControls();
    }

    function updatePaginationControls() {
        var totalItems = filteredReleases.length;
        totalPages = Math.ceil(totalItems / perPage);
        if (totalPages === 0) totalPages = 1;
        
        // Update page selector
        var pageSelect = document.getElementById('page-select');
        if (pageSelect) {
            if (pageSelect.options.length !== totalPages) {
                pageSelect.innerHTML = '';
                for (var i = 1; i <= totalPages; i++) {
                    var opt = document.createElement('option');
                    opt.value = i;
                    opt.textContent = i;
                    if (i === currentPage) opt.selected = true;
                    pageSelect.appendChild(opt);
                }
            } else {
                pageSelect.value = currentPage;
            }
        }
        
        // Render pagination from the current result count. This keeps the bottom
        // controls in sync with search results and allows page 8+ to appear.
        var pagination = document.getElementById('pagination');
        if (pagination) {
            pagination.innerHTML = '';

            function addPageButton(page) {
                var button = document.createElement('span');
                button.className = 'page-num' + (page === currentPage ? ' active' : '');
                button.setAttribute('data-page', page);
                button.textContent = page;
                button.setAttribute('role', 'button');
                button.setAttribute('tabindex', '0');
                button.setAttribute('aria-current', page === currentPage ? 'page' : 'false');
                pagination.appendChild(button);
            }

            function addEllipsis() {
                var ellipsis = document.createElement('span');
                ellipsis.className = 'page-ellipsis';
                ellipsis.textContent = '…';
                ellipsis.setAttribute('aria-hidden', 'true');
                pagination.appendChild(ellipsis);
            }

            if (currentPage > 1) {
                var prev = document.createElement('span');
                prev.className = 'page-arrow';
                prev.id = 'prev-page';
                prev.setAttribute('data-page-action', 'prev');
                prev.setAttribute('role', 'button');
                prev.setAttribute('tabindex', '0');
                prev.textContent = '«';
                pagination.appendChild(prev);
            }

            // Show at most five page numbers at once, sliding with the current page.
            // Example: page 3 of 9 shows 1, 2, 3, 4, 5.
            var visiblePageCount = Math.min(5, totalPages);
            var rangeStart = Math.max(1, Math.min(currentPage - 1, totalPages - visiblePageCount + 1));
            var rangeEnd = Math.min(totalPages, rangeStart + visiblePageCount - 1);
            for (var p = rangeStart; p <= rangeEnd; p++) addPageButton(p);

            if (currentPage < totalPages) {
                var next = document.createElement('span');
                next.className = 'page-arrow';
                next.id = 'next-page';
                next.setAttribute('data-page-action', 'next');
                next.setAttribute('role', 'button');
                next.setAttribute('tabindex', '0');
                next.textContent = '»';
                pagination.appendChild(next);
            }
        }
        
        console.log('Page ' + currentPage + ' of ' + totalPages);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initCatalog);
    } else {
        initCatalog();
    }
})();
