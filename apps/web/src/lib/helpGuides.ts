export type HelpGuideId =
  | 'dashboard'
  | 'campaign-spend'
  | 'meta-assets'
  | 'meta-funding'
  | 'clients'
  | 'team'
  | 'vendors'
  | 'finance'
  | 'reconciliation';

export interface HelpGuideConfig {
  id: HelpGuideId;
  title: string;
  duration: string;
  summary: string;
  /**
   * Supports:
   * - Local video file placed in apps/web/public/guides/ (e.g. "/guides/dashboard.mp4")
   * - YouTube / Unlisted URL (youtube.com/watch?v=... or youtu.be/...)
   * - Loom share URL (loom.com/share/...)
   * - Google Drive share URL (drive.google.com/file/d/.../view)
   */
  videoUrl?: string;
  steps: string[];
  tip?: string;
}

export const HELP_GUIDES: Record<HelpGuideId, HelpGuideConfig> = {
  dashboard: {
    id: 'dashboard',
    title: 'Dashboard Quick Tour',
    duration: '18 sec',
    summary: 'See your live agency balances, active ad accounts, stuck funds, and priority alerts in one glance.',
    videoUrl: '/guides/dashboard.mp4',
    steps: [
      'Check the 4 top cards for Agency Float, Client Wallets, Vendor Payable, and Locked Funds (click any card to jump to its details).',
      'Use Active Accounts to check live balances and click "Spend" on any row to inspect Campaign Spend for custom dates.',
      'Switch to the Stuck Funds tab to see only restricted accounts that still hold money — ₹0.00 accounts stay hidden.',
      'Review Alerts on the right (critical issues appear first) and click the tick icon once handled.'
    ],
    tip: 'Click "Campaign Spend" right next to Dashboard anytime to check exact campaign spend and funds added between any two dates.'
  },
  'campaign-spend': {
    id: 'campaign-spend',
    title: 'Campaign Spend & Custom Date Reports',
    duration: '18 sec',
    summary: 'Inspect exact Meta campaign spend, remaining budget, funds added, and available balance for any custom date range.',
    videoUrl: '/guides/campaign-spend.mp4',
    steps: [
      'Click "Campaign Spend" next to Dashboard (or "Spend" on any active Ad Account row).',
      'Pick the Ad Account and choose either All Campaigns or one specific Campaign (paused campaigns still show historical spend).',
      'Select any custom From → To date range (or use 7d, 30d, or This Month presets).',
      'Review live Campaign Spend, Budget Remaining, Funds Added in Range, Available Balance, and the daily trend chart.'
    ],
    tip: 'Campaign spend and budgets come live from Meta, while Funds Added and Available Balance are tracked at the Ad Account level.'
  },
  'meta-assets': {
    id: 'meta-assets',
    title: 'Meta Assets & Connections',
    duration: '18 sec',
    summary: 'Connect Meta accounts via Facebook Login or Access Token, sync live data, and inspect Campaign Spend.',
    videoUrl: '/guides/meta-assets.mp4',
    steps: [
      'Click "Connect Facebook Profile" or "Connect Access Token" to link Meta Business Portfolios and Ad Accounts.',
      'Click "Connected Profiles" to expand/collapse linked profiles, or "Manage Connections" to inspect or disconnect any profile.',
      'Use Search, Status, Portfolio, and Sort filters to find any Ad Account quickly.',
      'Click "Campaigns" on any Ad Account row to view spend, budget remaining, and funds added for any custom date range.'
    ],
    tip: 'Short-lived access tokens from your Meta App are automatically extended to 60 days when connected.'
  },
  'meta-funding': {
    id: 'meta-funding',
    title: 'Meta Funding & Chrome Extension',
    duration: '18 sec',
    summary: 'Pair the Ads Control Companion extension and track UPI QR or Card top-ups cleanly.',
    videoUrl: '/guides/meta-funding.mp4',
    steps: [
      'Open "Extension devices" and click "Generate pairing code" to pair your Chrome extension once.',
      'Add funds normally in Meta Ads Manager — the extension detects the exact amount and payment method (UPI QR or Card).',
      'Track every captured payment under "Payment activity" and verify pending items under "Finance review".'
    ]
  },
  clients: {
    id: 'clients',
    title: 'Clients, Wallets & Client Portal',
    duration: '18 sec',
    summary: 'Create clients, record payments into their wallet, allocate funds, and share Client Portal access.',
    videoUrl: '/guides/clients.mp4',
    steps: [
      'Add a new client and record their received payment to credit their Client Wallet.',
      'Allocate wallet funds to a Meta Ad Account or campaign job.',
      'Open the "Client portal" tab to set a read-only email/password and assign campaigns so the client can view live spend.'
    ]
  },
  team: {
    id: 'team',
    title: 'Team & Users Setup',
    duration: '18 sec',
    summary: 'Create team member accounts, assign Meta Ad Accounts, and share login credentials.',
    videoUrl: '/guides/team.mp4',
    steps: [
      'Click "Add User" and enter the member’s Name, Email, Password (min 6 chars), and Role (Admin, Ads Manager, or Finance).',
      'For an Ads Manager, click "Assign Accounts" next to their name so they only see their assigned Ad Accounts.',
      'Share the live portal URL along with the email and password you created so they can sign in immediately.'
    ]
  },
  vendors: {
    id: 'vendors',
    title: 'Vendors & Credit Batches',
    duration: '18 sec',
    summary: 'Track vendor funding credit lines, repayments, and overpayment receivables.',
    videoUrl: '/guides/vendors.mp4',
    steps: [
      'Add a funding vendor and record each credit batch received.',
      'Log repayments against open batches — outstanding payables update automatically.',
      'Any overpayment is tracked cleanly under Vendor Receivables.'
    ]
  },
  finance: {
    id: 'finance',
    title: 'Financial Ledger',
    duration: '18 sec',
    summary: 'Inspect balanced double-entry journal postings and post manual adjustments when needed.',
    videoUrl: '/guides/finance.mp4',
    steps: [
      'Every client payment, allocation, and vendor transaction is automatically posted as a balanced Debit/Credit journal entry.',
      'Use filters to audit entries by transaction type or date.',
      'Click "Post Entry" only for approved manual journal adjustments.'
    ]
  },
  reconciliation: {
    id: 'reconciliation',
    title: '3-Way Reconciliation',
    duration: '18 sec',
    summary: 'Verify that Meta reported balances, Ledger balances, and allocated Fund Lots match.',
    videoUrl: '/guides/reconciliation.mp4',
    steps: [
      'Click "Run Reconciliation" to compare Meta balances against Ledger and Fund Lot ownership.',
      'Green "Matched" accounts are fully balanced; review any "Variance" rows to resolve discrepancies.'
    ]
  }
};

export interface ResolvedVideoSource {
  kind: 'video' | 'iframe';
  src: string;
}

export function resolveHelpVideoSource(rawUrl?: string): ResolvedVideoSource | null {
  const url = rawUrl?.trim();
  if (!url) return null;

  // Local or direct MP4/WebM file
  if (url.startsWith('/') || /\.(mp4|webm|ogg)(\?.*)?$/i.test(url)) {
    return { kind: 'video', src: url };
  }

  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();

    // YouTube
    if (host.includes('youtube.com') || host.includes('youtu.be')) {
      let videoId = '';
      if (host.includes('youtu.be')) {
        videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
      } else if (parsed.pathname.startsWith('/embed/')) {
        videoId = parsed.pathname.split('/')[2] || '';
      } else if (parsed.pathname.startsWith('/shorts/')) {
        videoId = parsed.pathname.split('/')[2] || '';
      } else {
        videoId = parsed.searchParams.get('v') || '';
      }
      if (videoId) {
        return {
          kind: 'iframe',
          src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?rel=0&modestbranding=1`
        };
      }
    }

    // Loom
    if (host.includes('loom.com')) {
      const embedUrl = url.replace('/share/', '/embed/');
      return { kind: 'iframe', src: embedUrl };
    }

    // Google Drive
    if (host.includes('drive.google.com')) {
      const match = parsed.pathname.match(/\/file\/d\/([^/]+)/);
      if (match?.[1]) {
        return { kind: 'iframe', src: `https://drive.google.com/file/d/${match[1]}/preview` };
      }
    }

    return { kind: 'video', src: url };
  } catch {
    return null;
  }
}
