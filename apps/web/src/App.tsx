import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/state/auth';
import { Login } from '@/pages/Login';
import { StorePicker } from '@/pages/StorePicker';
import { Dashboard } from '@/pages/Dashboard';
import { Orders } from '@/pages/Orders';
import { OrderDetail } from '@/pages/OrderDetail';
import { Messages } from '@/pages/Messages';
import { Returns } from '@/pages/Returns';
import { Agents } from '@/pages/Agents';
import { Settings } from '@/pages/Settings';
import { Toaster } from '@/components/ui';

function Guard({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="picker"><span className="muted">Yükleniyor</span></div>;
  if (!user) return <Navigate to="/login" state={{ from: loc }} replace />;
  return children;
}

export function App() {
  const { user, loading } = useAuth();
  return (
    <>
      <Routes>
        <Route path="/login" element={!loading && user ? <Navigate to="/stores" replace /> : <Login />} />
        <Route path="/stores" element={<Guard><StorePicker /></Guard>} />
        <Route path="/s/:storeId" element={<Guard><Dashboard /></Guard>} />
        <Route path="/s/:storeId/orders" element={<Guard><Orders /></Guard>} />
        <Route path="/s/:storeId/orders/:orderId" element={<Guard><OrderDetail /></Guard>} />
        <Route path="/s/:storeId/messages" element={<Guard><Messages /></Guard>} />
        <Route path="/s/:storeId/returns" element={<Guard><Returns /></Guard>} />
        <Route path="/s/:storeId/agents" element={<Guard><Agents /></Guard>} />
        <Route path="/s/:storeId/settings" element={<Guard><Settings /></Guard>} />
        <Route path="*" element={<Navigate to="/stores" replace />} />
      </Routes>
      <Toaster />
    </>
  );
}
