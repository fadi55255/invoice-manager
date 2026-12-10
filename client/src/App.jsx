import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import Login from './pages/Login';
import Register from './pages/Register';
import ForgotPassword from './pages/ForgotPassword';
import { ContactsList } from './pages/ContactsList';
import { ContactForm } from './pages/ContactForm';
import { InvoicesList } from './pages/InvoicesList';
import { api, ApiError } from './api/api';
import { fetchInvoices } from './api/invoicesApi';
import { INITIAL_CONTACTS, INITIAL_INVOICES } from './utils/mockData';
import PaymentsPage from './pages/PaymentsPage';
import TeamPage from './pages/TeamPage';
import CompanySettings from './pages/CompanySettings';
import UsersPage from './pages/UsersPage';
import ProfilePage from './pages/ProfilePage';
import InvoiceDetailsPage from './pages/InvoiceDetailsPage';

const WorkspaceDataContext = createContext(null);

function useWorkspaceData() {
  return useContext(WorkspaceDataContext);
}

function WorkspaceDataProvider({ children }) {
  const [dataMode, setDataMode] = useState('checking');
  const [apiNotice, setApiNotice] = useState(null);
  const [contacts, setContacts] = useState(INITIAL_CONTACTS);
  const [invoices, setInvoices] = useState(INITIAL_INVOICES);

  useEffect(() => {
    let cancelled = false;
    async function loadInitialData() {
      try {
        const [liveContacts, liveInvoices] = await Promise.all([
          api.listContacts(),
          api.listInvoices(),
        ]);
        if (!cancelled) {
          setContacts(liveContacts);
          setInvoices(liveInvoices);
          setDataMode('live');
        }
      } catch {
        if (!cancelled) {
          setDataMode('mock');
        }
      }
    }
    loadInitialData();
    return () => {
      cancelled = true;
    };
  }, []);

  const saveContact = async (values, existingId) => {
    setApiNotice(null);
    if (dataMode === 'live') {
      try {
        if (existingId) {
          const updated = await api.updateContact(existingId, values);
          setContacts((prev) =>
            prev.map((c) => (c.id === existingId ? updated : c))
          );
        } else {
          const created = await api.createContact(values);
          setContacts((prev) => [created, ...prev]);
        }
        return true;
      } catch (err) {
        setApiNotice(
          err instanceof ApiError
            ? err.message
            : 'Erreur lors de la sauvegarde du contact.'
        );
        return false;
      }
    }

    if (existingId) {
      setContacts((prev) =>
        prev.map((c) => (c.id === existingId ? { ...c, ...values } : c))
      );
    } else {
      const created = {
        ...values,
        id: `c-${Date.now()}`,
        invoiceCount: 0,
        archived: false,
      };
      setContacts((prev) => [created, ...prev]);
    }
    return true;
  };

  const toggleArchiveContact = async (id, currentlyArchived) => {
    setApiNotice(null);
    const target = contacts.find((c) => c.id === id);
    const isArchivedNow =
      currentlyArchived !== undefined ? currentlyArchived : Boolean(target?.archived);

    if (dataMode === 'live') {
      try {
        const updated = isArchivedNow
          ? await api.restoreContact(id)
          : await api.archiveContact(id);
        setContacts((prev) => {
          const exists = prev.some((c) => c.id === id);
          return exists
            ? prev.map((c) => (c.id === id ? updated : c))
            : [updated, ...prev];
        });
        return true;
      } catch (err) {
        setApiNotice(
          err instanceof ApiError
            ? err.message
            : "Impossible de modifier le statut d'archivage."
        );
        return false;
      }
    }

    setContacts((prev) =>
      prev.map((c) => (c.id === id ? { ...c, archived: !c.archived } : c))
    );
    return true;
  };

  return (
    <WorkspaceDataContext.Provider
      value={{
        dataMode,
        contacts,
        invoices,
        apiNotice,
        setApiNotice,
        saveContact,
        toggleArchiveContact,
      }}
    >
      {children}
    </WorkspaceDataContext.Provider>
  );
}

function ApiNoticeBanner() {
  const { apiNotice, setApiNotice } = useWorkspaceData();
  if (!apiNotice) return null;

  return (
    <div className="mb-4 px-4 py-3 rounded-xl bg-[#FDECEC] border border-[#F5C2C2] text-[#B91C1C] text-[13px] flex items-center justify-between">
      <span>{apiNotice}</span>
      <button
        type="button"
        onClick={() => setApiNotice(null)}
        className="text-xs font-semibold underline ml-4"
      >
        Fermer
      </button>
    </div>
  );
}

function ContactsListRoute() {
  const navigate = useNavigate();
  const {
    dataMode,
    contacts: fallbackContacts,
    setApiNotice,
    toggleArchiveContact,
  } = useWorkspaceData();

  const [filters, setFilters] = useState({
    activeTab: 'all',
    city: 'all',
    q: '',
  });
  const [filteredContacts, setFilteredContacts] = useState([]);
  const [counts, setCounts] = useState({ all: 0, client: 0, fournisseur: 0, archived: 0 });
  const [cities, setCities] = useState([]);
  const [isFetching, setIsFetching] = useState(false);
  const [serverReady, setServerReady] = useState(false);

  const loadFilteredContacts = useCallback(async (activeFilters) => {
    setIsFetching(true);
    try {
      const typeParam =
        activeFilters.activeTab === 'client' || activeFilters.activeTab === 'fournisseur'
          ? activeFilters.activeTab
          : 'all';
      const archivedParam = activeFilters.activeTab === 'archived' ? 'true' : 'false';

      const res = await api.getContacts({
        type: typeParam,
        archived: archivedParam,
        city: activeFilters.city !== 'all' ? activeFilters.city : undefined,
        q: activeFilters.q || undefined,
        limit: 100,
      });

      setFilteredContacts(res.data || []);
      if (res.counts) setCounts(res.counts);
      if (res.cities) setCities(res.cities);
      setServerReady(true);
    } catch {
      setServerReady(false);
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    if (dataMode === 'mock') {
      setServerReady(false);
      return;
    }
    loadFilteredContacts(filters);
  }, [dataMode, filters, loadFilteredContacts]);

  const handleFiltersChange = useCallback((patch) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleToggleArchive = async (id) => {
    const current = filteredContacts.find((c) => c.id === id);
    const ok = await toggleArchiveContact(id, current?.archived);
    if (ok && serverReady) {
      await loadFilteredContacts(filters);
    }
  };

  return (
    <>
      <ApiNoticeBanner />
      <ContactsList
        contacts={serverReady ? filteredContacts : fallbackContacts}
        serverFiltering={serverReady}
        filters={filters}
        onFiltersChange={handleFiltersChange}
        counts={counts}
        cities={cities}
        isFetching={isFetching}
        onAddNew={() => {
          setApiNotice(null);
          navigate('/contacts/new');
        }}
        onEdit={(contact) => {
          setApiNotice(null);
          navigate(`/contacts/${contact.id}/edit`);
        }}
        onToggleArchive={handleToggleArchive}
      />
    </>
  );
}

function ContactFormRoute() {
  const navigate = useNavigate();
  const { id } = useParams();
  const { contacts, setApiNotice, saveContact, toggleArchiveContact } =
    useWorkspaceData();

  const [fetchedContact, setFetchedContact] = useState(null);
  const localMatch = id ? contacts.find((c) => c.id === id) || null : null;

  useEffect(() => {
    if (!id || localMatch) return undefined;
    let cancelled = false;
    api
      .getContactById(id)
      .then((c) => {
        if (!cancelled) setFetchedContact(c);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, localMatch]);

  const editingContact = localMatch || fetchedContact;

  const handleSave = async (values, existingId) => {
    const ok = await saveContact(values, existingId);
    if (ok) navigate('/contacts');
  };

  const handleArchive = async (contactId) => {
    const ok = await toggleArchiveContact(contactId, editingContact?.archived);
    if (ok) navigate('/contacts');
  };

  return (
    <>
      <ApiNoticeBanner />
      <ContactForm
        key={`${id || 'new'}-${editingContact?.id || ''}`}
        initialContact={editingContact}
        onSave={handleSave}
        onCancel={() => {
          setApiNotice(null);
          navigate('/contacts');
        }}
        onArchive={handleArchive}
      />
    </>
  );
}

const DEFAULT_INVOICE_FILTERS = {
  direction: 'all',
  status: 'all',
  dateFrom: '',
  dateTo: '',
  dateField: 'issueDate',
  period: 'all',
  q: '',
  page: 1,
  limit: 8,
};

function InvoicesListRoute() {
  const { can } = useAuth();
  const [filters, setFilters] = useState(DEFAULT_INVOICE_FILTERS);
  const [invoices, setInvoices] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 8, total: 0, totalPages: 1 });
  const [summary, setSummary] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Load contacts once for the create-invoice form dropdown
  useEffect(() => {
    let cancelled = false;
    api
      .listContacts()
      .then((loadedContacts) => {
        if (!cancelled) setContacts(loadedContacts);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const loadFilteredInvoices = useCallback(async (activeFilters) => {
    // Skip API call while user has an invalid date range selected
    if (activeFilters.dateFrom && activeFilters.dateTo && activeFilters.dateFrom > activeFilters.dateTo) {
      return;
    }

    setIsFetching(true);
    try {
      const response = await fetchInvoices(activeFilters);
      setInvoices(response.data || []);
      setPagination(
        response.pagination || { page: 1, limit: activeFilters.limit, total: 0, totalPages: 1 }
      );
      if (response.summary) setSummary(response.summary);
      setHasLoaded(true);
      setLoadError('');
    } catch (error) {
      setLoadError(
        error instanceof ApiError && error.status === 401
          ? 'Votre session a expiré. Reconnectez-vous.'
          : error instanceof ApiError && error.status === 403
            ? 'Vous n’avez pas accès aux factures.'
            : error instanceof ApiError && error.status === 400
              ? error.message
              : 'Impossible de charger les factures. Vérifiez que le serveur est démarré.'
      );
    } finally {
      setInitialLoading(false);
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    loadFilteredInvoices(filters);
  }, [filters, loadFilteredInvoices]);

  const handleFiltersChange = useCallback((patch) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const reloadInvoices = useCallback(() => {
    loadFilteredInvoices(filters);
  }, [filters, loadFilteredInvoices]);

  if (initialLoading) {
    return <p className="text-[14px] text-[#6B7280]">Chargement des factures...</p>;
  }

  return (
    <>
      {loadError && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[#F5C2C2] bg-[#FDECEC] px-4 py-3 text-[13px] text-[#B91C1C]"
        >
          {loadError}
        </div>
      )}
      {hasLoaded && (
        <InvoicesList
          invoices={invoices}
          contacts={contacts}
          readOnly={!can('invoices.create')}
          canSend={can('invoices.send')}
          serverFiltering
          filters={filters}
          onFiltersChange={handleFiltersChange}
          pagination={pagination}
          summary={summary}
          isFetching={isFetching}
          onInvoiceCreated={reloadInvoices}
          onInvoiceReplaced={reloadInvoices}
          onInvoiceSent={reloadInvoices}
        />
      )}
    </>
  );
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? children : <Navigate to="/login" replace />;
}

/** Sends users without the permission back to the dashboard (the API also refuses with 403). */
function PermissionRoute({ action, children }) {
  const { can } = useAuth();
  return can(action) ? children : <Navigate to="/dashboard" replace />;
}

function PlaceholderPage({ title, subtitle }) {
  return (
    <div>
      <h1 className="text-[24px] font-semibold text-[#171717]">{title}</h1>
      <p className="text-[14px] text-[#6B7280] mt-1">{subtitle}</p>
      <div className="mt-6 bg-white border border-[#E5E7EB] rounded-[12px] p-6 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
        <p className="text-[14px] text-[#6B7280]">
          {title} module content will be rendered here.
        </p>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Auth Routes */}
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />

          {/* Protected App Routes with Sidebar */}
          <Route
            element={
              <ProtectedRoute>
                <WorkspaceDataProvider>
                  <Layout />
                </WorkspaceDataProvider>
              </ProtectedRoute>
            }
          >
            <Route
              path="/dashboard"
              element={
                <PlaceholderPage
                  title="Dashboard"
                  subtitle="Overview of receivables, payables, and overdue invoices"
                />
              }
            />
            <Route path="/contacts" element={<ContactsListRoute />} />
            <Route path="/contacts/new" element={<ContactFormRoute />} />
            <Route path="/contacts/:id/edit" element={<ContactFormRoute />} />
            <Route path="/invoices" element={<InvoicesListRoute />} />
            <Route path="/invoices/:id" element={<InvoiceDetailsPage />} />
            <Route
              path="/payments"
              element={<PaymentsPage />}
            />
            <Route
              path="/users"
              element={
                <PermissionRoute action="members.read">
                  <UsersPage />
                </PermissionRoute>
              }
            />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/business/team" element={<TeamPage />} />
            <Route path="/settings" element={<CompanySettings />} />
          </Route>

          {/* Default Redirect */}
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}