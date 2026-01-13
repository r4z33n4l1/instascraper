// InstaTracker History Page Logic

// State
let allChanges = { followers: [], following: [] };
let allSnapshots = [];
let filteredChanges = [];
let currentPage = 1;
const itemsPerPage = 50;

// DOM Elements
const elements = {
  totalSnapshots: document.getElementById('total-snapshots'),
  netFollowers: document.getElementById('net-followers'),
  netFollowersDetail: document.getElementById('net-followers-detail'),
  followersGained: document.getElementById('followers-gained'),
  followersLost: document.getElementById('followers-lost'),
  searchInput: document.getElementById('search'),
  filterType: document.getElementById('filter-type'),
  filterCategory: document.getElementById('filter-category'),
  exportBtn: document.getElementById('export-btn'),
  changesList: document.getElementById('changes-list'),
  changesCount: document.getElementById('changes-count'),
  changesPagination: document.getElementById('changes-pagination'),
  snapshotsList: document.getElementById('snapshots-list'),
  snapshotsCount: document.getElementById('snapshots-count'),
  prevPage: document.getElementById('prev-page'),
  nextPage: document.getElementById('next-page'),
  pageInfo: document.getElementById('page-info'),
  changesSection: document.getElementById('changes-section'),
  snapshotsSection: document.getElementById('snapshots-section')
};

const tabBtns = document.querySelectorAll('.tab-btn');

// ============ Utility Functions ============

function formatTimestamp(timestamp) {
  const date = new Date(timestamp);
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatDate(timestamp) {
  const date = new Date(timestamp);
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatNumber(num) {
  return num.toLocaleString();
}

function getDefaultAvatar() {
  return 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0OCIgaGVpZ2h0PSI0OCIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSIjZGJkYmRiIj48Y2lyY2xlIGN4PSIxMiIgY3k9IjgiIHI9IjQiLz48cGF0aCBkPSJNMTIgMTRjLTYuNjMgMC0xMiAyLjY5LTEyIDZ2MmgyNHYtMmMwLTMuMzEtNS4zNy02LTEyLTZ6Ii8+PC9zdmc+';
}

// ============ API Communication ============

async function sendMessage(action, data = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ action, ...data }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else if (response?.error) {
        reject(new Error(response.error));
      } else {
        resolve(response);
      }
    });
  });
}

// ============ Data Loading ============

async function loadData() {
  try {
    const [changes, snapshots] = await Promise.all([
      sendMessage('getChanges'),
      sendMessage('getSnapshots')
    ]);

    allChanges = changes || { followers: [], following: [] };
    allSnapshots = snapshots || [];

    updateStats();
    applyFilters();
    renderSnapshots();
  } catch (error) {
    console.error('Failed to load data:', error);
  }
}

// ============ Stats ============

function updateStats() {
  // Total snapshots
  elements.totalSnapshots.textContent = allSnapshots.length;

  // Count followers gained/lost
  const followersGained = allChanges.followers.filter(c => c.type === 'gained').length;
  const followersLost = allChanges.followers.filter(c => c.type === 'lost').length;
  const netFollowers = followersGained - followersLost;

  elements.followersGained.textContent = '+' + formatNumber(followersGained);
  elements.followersLost.textContent = '-' + formatNumber(followersLost);

  elements.netFollowers.textContent = (netFollowers >= 0 ? '+' : '') + formatNumber(netFollowers);
  elements.netFollowers.className = 'value ' + (netFollowers >= 0 ? 'positive' : 'negative');

  if (allSnapshots.length >= 2) {
    const first = allSnapshots[0];
    const last = allSnapshots[allSnapshots.length - 1];
    const actualNet = last.followerCount - first.followerCount;
    elements.netFollowersDetail.textContent = `${formatNumber(first.followerCount)} → ${formatNumber(last.followerCount)}`;
  }
}

// ============ Filtering ============

function applyFilters() {
  const searchTerm = elements.searchInput.value.toLowerCase();
  const typeFilter = elements.filterType.value;
  const categoryFilter = elements.filterCategory.value;

  // Combine and sort all changes
  let combined = [];

  if (categoryFilter === 'all' || categoryFilter === 'followers') {
    combined = combined.concat(
      allChanges.followers.map(c => ({ ...c, category: 'followers' }))
    );
  }

  if (categoryFilter === 'all' || categoryFilter === 'following') {
    combined = combined.concat(
      allChanges.following.map(c => ({ ...c, category: 'following' }))
    );
  }

  // Apply type filter
  if (typeFilter !== 'all') {
    combined = combined.filter(c => c.type === typeFilter);
  }

  // Apply search filter
  if (searchTerm) {
    combined = combined.filter(c =>
      c.username.toLowerCase().includes(searchTerm) ||
      (c.fullName && c.fullName.toLowerCase().includes(searchTerm))
    );
  }

  // Sort by timestamp (newest first)
  combined.sort((a, b) => b.timestamp - a.timestamp);

  filteredChanges = combined;
  currentPage = 1;
  renderChanges();
}

// ============ Rendering ============

function renderChanges() {
  const totalPages = Math.ceil(filteredChanges.length / itemsPerPage);
  const startIdx = (currentPage - 1) * itemsPerPage;
  const endIdx = startIdx + itemsPerPage;
  const pageChanges = filteredChanges.slice(startIdx, endIdx);

  elements.changesCount.textContent = `${filteredChanges.length} changes`;

  if (pageChanges.length === 0) {
    elements.changesList.innerHTML = `
      <div class="empty-state">
        <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
          <circle cx="9" cy="7" r="4"></circle>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
          <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
        </svg>
        <h3>No Changes Found</h3>
        <p>${filteredChanges.length === 0 && allChanges.followers.length === 0 && allChanges.following.length === 0
          ? 'Take your first snapshot to start tracking changes.'
          : 'No changes match your current filters.'}</p>
      </div>
    `;
    elements.changesPagination.classList.add('hidden');
    return;
  }

  elements.changesList.innerHTML = pageChanges.map(change => `
    <div class="change-item">
      <img
        class="change-avatar"
        src="${change.profilePicUrl || getDefaultAvatar()}"
        alt="${change.username}"
        onerror="this.src='${getDefaultAvatar()}'"
      >
      <div class="change-info">
        <div class="change-username">
          <a href="https://www.instagram.com/${change.username}" target="_blank">
            ${change.username}
          </a>
        </div>
        <div class="change-name">${change.fullName || ''} &middot; ${change.category}</div>
      </div>
      <div class="change-time">${formatTimestamp(change.timestamp)}</div>
      <span class="change-type ${change.type}">
        ${change.type === 'gained'
          ? (change.category === 'followers' ? 'New Follower' : 'Started Following')
          : (change.category === 'followers' ? 'Unfollowed You' : 'Unfollowed')}
      </span>
    </div>
  `).join('');

  // Pagination
  if (totalPages > 1) {
    elements.changesPagination.classList.remove('hidden');
    elements.pageInfo.textContent = `Page ${currentPage} of ${totalPages}`;
    elements.prevPage.disabled = currentPage === 1;
    elements.nextPage.disabled = currentPage === totalPages;
  } else {
    elements.changesPagination.classList.add('hidden');
  }
}

function renderSnapshots() {
  elements.snapshotsCount.textContent = `${allSnapshots.length} snapshots`;

  if (allSnapshots.length === 0) {
    elements.snapshotsList.innerHTML = `
      <div class="empty-state">
        <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
          <line x1="16" y1="2" x2="16" y2="6"></line>
          <line x1="8" y1="2" x2="8" y2="6"></line>
          <line x1="3" y1="10" x2="21" y2="10"></line>
        </svg>
        <h3>No Snapshots Yet</h3>
        <p>Open the extension popup and take your first snapshot.</p>
      </div>
    `;
    return;
  }

  // Show snapshots in reverse chronological order
  const snapshotsReversed = [...allSnapshots].reverse();

  elements.snapshotsList.innerHTML = snapshotsReversed.map((snapshot, idx) => {
    const prevSnapshot = snapshotsReversed[idx + 1];
    let followerChange = null;
    let followingChange = null;

    if (prevSnapshot) {
      followerChange = snapshot.followerCount - prevSnapshot.followerCount;
      followingChange = snapshot.followingCount - prevSnapshot.followingCount;
    }

    return `
      <div class="snapshot-item">
        <div class="snapshot-date">${formatDate(snapshot.timestamp)}</div>
        <div class="snapshot-stats">
          <div class="snapshot-stat">
            <span class="snapshot-stat-value">
              ${formatNumber(snapshot.followerCount)}
              ${followerChange !== null ? `
                <span class="snapshot-change ${followerChange >= 0 ? 'positive' : 'negative'}">
                  ${followerChange >= 0 ? '+' : ''}${followerChange}
                </span>
              ` : ''}
            </span>
            <span class="snapshot-stat-label">Followers</span>
          </div>
          <div class="snapshot-stat">
            <span class="snapshot-stat-value">
              ${formatNumber(snapshot.followingCount)}
              ${followingChange !== null ? `
                <span class="snapshot-change ${followingChange >= 0 ? 'positive' : 'negative'}">
                  ${followingChange >= 0 ? '+' : ''}${followingChange}
                </span>
              ` : ''}
            </span>
            <span class="snapshot-stat-label">Following</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// ============ Export ============

function exportToCSV() {
  if (filteredChanges.length === 0) {
    alert('No changes to export.');
    return;
  }

  const headers = ['Username', 'Full Name', 'Type', 'Category', 'Date'];
  const rows = filteredChanges.map(change => [
    change.username,
    change.fullName || '',
    change.type,
    change.category,
    new Date(change.timestamp).toISOString()
  ]);

  const csv = [
    headers.join(','),
    ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `instatracker-export-${new Date().toISOString().split('T')[0]}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

// ============ Event Listeners ============

// Tab switching
tabBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    tabBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    const tab = btn.dataset.tab;
    elements.changesSection.classList.toggle('hidden', tab !== 'changes');
    elements.snapshotsSection.classList.toggle('hidden', tab !== 'snapshots');
  });
});

// Filters
elements.searchInput.addEventListener('input', () => {
  applyFilters();
});

elements.filterType.addEventListener('change', () => {
  applyFilters();
});

elements.filterCategory.addEventListener('change', () => {
  applyFilters();
});

// Pagination
elements.prevPage.addEventListener('click', () => {
  if (currentPage > 1) {
    currentPage--;
    renderChanges();
    window.scrollTo(0, 0);
  }
});

elements.nextPage.addEventListener('click', () => {
  const totalPages = Math.ceil(filteredChanges.length / itemsPerPage);
  if (currentPage < totalPages) {
    currentPage++;
    renderChanges();
    window.scrollTo(0, 0);
  }
});

// Export
elements.exportBtn.addEventListener('click', exportToCSV);

// ============ Initialize ============

document.addEventListener('DOMContentLoaded', loadData);
