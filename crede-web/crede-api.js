/**
 * CREDÉ Centralized API Client
 * Standard backend envelope:
 *   Success: { success: true, data, message, requestId }
 *   Error:   { success: false, error: { code, message }, requestId }
 */
(function (global) {
  const DEFAULT_API_BASE = 'http://localhost:4000/api/v1';
  const REQUEST_TIMEOUT_MS = 12000;

  class CredeApiClient {
    constructor(baseUrl) {
      this.baseUrl = (baseUrl || this.detectBaseUrl()).replace(/\/+$/, '');
      this.healthUrl = this.baseUrl.replace(/\/api\/v1$/, '') + '/health';
      this.accessToken = sessionStorage.getItem('crede_access_token') || null;
      this.refreshToken = sessionStorage.getItem('crede_refresh_token') || null;
    }

    detectBaseUrl() {
      if (global.CREDE_API_BASE) return global.CREDE_API_BASE;
      try {
        const saved = localStorage.getItem('crede_api_base');
        if (saved) return saved;
      } catch {
        // Ignore storage restrictions.
      }
      // Same-origin auto-detect when served behind Nginx or a production domain.
      if (global.location && /^https?:$/i.test(global.location.protocol)) {
        const host = global.location.hostname;
        const port = global.location.port;
        const isLocalDevSplit = (host === 'localhost' || host === '127.0.0.1') && port === '3000';
        if (!isLocalDevSplit) {
          return `${global.location.origin}/api/v1`;
        }
      }
      return DEFAULT_API_BASE;
    }

    setTokens(accessToken, refreshToken) {
      this.accessToken = accessToken || null;
      this.refreshToken = refreshToken || null;
      try {
        if (this.accessToken) sessionStorage.setItem('crede_access_token', this.accessToken);
        else sessionStorage.removeItem('crede_access_token');
        if (this.refreshToken) sessionStorage.setItem('crede_refresh_token', this.refreshToken);
        else sessionStorage.removeItem('crede_refresh_token');
      } catch {
        // Ignore storage restrictions.
      }
    }

    clearTokens() {
      this.setTokens(null, null);
    }

    async fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, { ...options, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    }

    async checkHealth() {
      try {
        const res = await this.fetchWithTimeout(this.healthUrl, { method: 'GET' }, 4500);
        if (!res.ok) return { online: false };
        const json = await res.json();
        return { online: true, ...(json.data || json) };
      } catch {
        return { online: false };
      }
    }

    async request(path, options = {}, allowRefresh = true) {
      const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      };
      if (this.accessToken) {
        headers.Authorization = `Bearer ${this.accessToken}`;
      }

      let res;
      try {
        res = await this.fetchWithTimeout(`${this.baseUrl}${path}`, {
          ...options,
          headers,
          credentials: 'include',
        });
      } catch (err) {
        const friendly = new Error(
          err && err.name === 'AbortError'
            ? 'Request timed out. Please check your backend connection.'
            : 'Unable to reach the CREDÉ backend server.',
        );
        friendly.code = err && err.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR';
        throw friendly;
      }

      const payload = await res.json().catch(() => null);

      if (res.status === 401 && allowRefresh && this.refreshToken && !path.startsWith('/auth/')) {
        const refreshed = await this.tryRefresh();
        if (refreshed) return this.request(path, options, false);
      }

      if (!res.ok || (payload && payload.success === false)) {
        const err = new Error(payload?.error?.message || `Request failed (${res.status})`);
        err.code = payload?.error?.code || 'HTTP_ERROR';
        err.status = res.status;
        err.requestId = payload?.requestId;
        throw err;
      }

      return payload?.data ?? payload;
    }

    async tryRefresh() {
      try {
        const res = await this.fetchWithTimeout(`${this.baseUrl}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ refreshToken: this.refreshToken }),
        }, 6000);
        const json = await res.json();
        if (!res.ok || !json?.success) {
          this.clearTokens();
          return false;
        }
        this.setTokens(json.data.accessToken, json.data.refreshToken);
        return true;
      } catch {
        this.clearTokens();
        return false;
      }
    }

    // Auth
    register(body) {
      return this.request('/auth/register', { method: 'POST', body: JSON.stringify(body) });
    }
    async login(body) {
      const data = await this.request('/auth/login', { method: 'POST', body: JSON.stringify(body) });
      this.setTokens(data.accessToken, data.refreshToken);
      return data;
    }
    async logout() {
      try { await this.request('/auth/logout', { method: 'POST' }, false); }
      finally { this.clearTokens(); }
    }
    async logoutAll() {
      try { await this.request('/auth/logout-all', { method: 'POST' }, false); }
      finally { this.clearTokens(); }
    }
    me() { return this.request('/auth/me'); }
    waitlist(email, source = 'landing') {
      return this.request('/auth/waitlist', { method: 'POST', body: JSON.stringify({ email, source }) });
    }
    setupMfa() { return this.request('/auth/mfa/setup', { method: 'POST' }); }
    enableMfa(code) { return this.request('/auth/mfa/enable', { method: 'POST', body: JSON.stringify({ code }) }); }

    // Shopping Platforms
    listMarketplaces() { return this.request('/marketplaces'); }
    marketplaceStatus(slug) { return this.request(`/marketplaces/${encodeURIComponent(slug)}/status`); }
    marketplaceProducts(slug) { return this.request(`/marketplaces/${encodeURIComponent(slug)}/products`); }
    recordOutboundClick(slug) {
      return this.request(`/marketplaces/${encodeURIComponent(slug)}/click`, { method: 'POST' });
    }
    createCheckoutSession(slug, body) {
      return this.request(`/marketplaces/${encodeURIComponent(slug)}/checkout-session`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    }

    // Dashboard & Payments
    paymentMethodsCatalog() { return this.request('/payments/methods-catalog'); }
    dashboardOverview() { return this.request('/dashboard/overview'); }
    dashboardNotifications() { return this.request('/dashboard/notifications'); }
    markNotificationRead(id) {
      return this.request(`/dashboard/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
    }
    setupPaymentMethod(body = {}) {
      return this.request('/payment-methods/setup-session', { method: 'POST', body: JSON.stringify(body) });
    }
    deletePaymentMethod(id) {
      return this.request(`/payment-methods/${encodeURIComponent(id)}`, { method: 'DELETE' });
    }
    createPaymentIntent(body) {
      return this.request('/payments/intents', { method: 'POST', body: JSON.stringify(body) });
    }
    confirmPaymentIntent(id) {
      return this.request(`/payments/${encodeURIComponent(id)}/confirm`, { method: 'POST' });
    }
    refundPaymentIntent(id, body) {
      return this.request(`/payments/${encodeURIComponent(id)}/refund`, { method: 'POST', body: JSON.stringify(body) });
    }

    // Rewards
    calculatorConfig() { return this.request('/rewards/calculator-config'); }
    rewardsOverview() { return this.request('/rewards/overview'); }
    requestRewardPayout(body) {
      return this.request('/rewards/payout-requests', { method: 'POST', body: JSON.stringify(body) });
    }

    // Privacy & Profile
    updateProfile(body) { return this.request('/users/me', { method: 'PATCH', body: JSON.stringify(body) }); }
    privacySettings() { return this.request('/privacy/settings'); }
    updatePrivacySettings(body) { return this.request('/privacy/settings', { method: 'PATCH', body: JSON.stringify(body) }); }
    activeSessions() { return this.request('/privacy/active-sessions'); }
    revokeSession(id) { return this.request(`/privacy/active-sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
    requestDataExport() { return this.request('/privacy/data-export', { method: 'POST' }); }
    requestDeletion(reason) {
      return this.request('/privacy/account-deletion-request', { method: 'POST', body: JSON.stringify({ reason }) });
    }

    // Support
    createSupportTicket(body) { return this.request('/support/tickets', { method: 'POST', body: JSON.stringify(body) }); }
    mySupportTickets() { return this.request('/support/tickets/me'); }

    // Admin
    adminDashboard() { return this.request('/admin/dashboard'); }
    adminRiskAlerts() { return this.request('/admin/risk-alerts'); }
    adminAuditLogs() { return this.request('/admin/audit-logs'); }
    adminSupportTickets() { return this.request('/admin/support-tickets'); }
    runLedgerReconciliation() { return this.request('/admin/reconciliation/ledger', { method: 'POST' }); }
  }

  global.CredeApi = new CredeApiClient();
})(window);
