import { createContext, useContext, useEffect, useState } from 'react';
import { api, ApiError } from '../api/api';
import { can as hasPermission } from '../utils/permissions';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [company, setCompany] = useState(null);
  const [token, setToken] = useState(() =>
    localStorage.getItem('invoice_manager_token')
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      if (!token) {
        setLoading(false);
        return;
      }

      try {
        const result = await api.getCurrentUser();
        if (!cancelled) {
          setUser(result.user);
          setCompany(result.company);
        }
      } catch (error) {
        if (!cancelled && error instanceof ApiError && error.status === 401) {
          localStorage.removeItem('invoice_manager_token');
          setToken(null);
          setUser(null);
          setCompany(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    hydrate();
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    const handleUnauthorized = () => {
      setToken(null);
      setUser(null);
      setCompany(null);
    };

    window.addEventListener('invoice-manager:unauthorized', handleUnauthorized);
    return () =>
      window.removeEventListener(
        'invoice-manager:unauthorized',
        handleUnauthorized
      );
  }, []);

  const login = async (email, password) => {
    const result = await api.login(email, password);
    if (result.status === 'pending') {
      setUser(null);
      setCompany(result.company);
      return result;
    }

    localStorage.setItem('invoice_manager_token', result.token);
    setToken(result.token);
    setUser(result.user);
    setCompany(result.company);
    return result;
  };

  const register = async ({
    username,
    email,
    password,
    mode,
    businessName,
    businessIdentifier,
  }) => {
    const result = await api.register({
      username,
      email,
      password,
      mode: mode === 'create' ? 'create_business' : 'join_business',
      businessName,
      businessIdentifier,
    });

    if (result.status === 'pending') {
      setUser(null);
      setCompany(result.company);
      return {
        ...result,
        businessIdentifier: result.company?.identifier,
      };
    }

    localStorage.setItem('invoice_manager_token', result.token);
    setToken(result.token);
    setUser(result.user);
    setCompany(result.company);
    return result;
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      // The local session is cleared even if the API is unavailable.
    } finally {
      localStorage.removeItem('invoice_manager_token');
      setToken(null);
      setUser(null);
      setCompany(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        company,
        setCompany,
        token,
        loading,
        login,
        register,
        logout,
        can: (action) => hasPermission(user?.role, action),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);
