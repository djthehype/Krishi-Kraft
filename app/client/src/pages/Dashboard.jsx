import { useAuth } from '../auth.jsx';
import AdminDashboard from './AdminDashboard.jsx';
import BuyerDashboard from './BuyerDashboard.jsx';
import FarmerDashboard from './FarmerDashboard.jsx';

export default function Dashboard() {
  const { user } = useAuth();
  return (
    <>
      <h1>Hello, {user.name.split(' ')[0]}</h1>
      <p className="muted">
        {user.role === 'farmer' && `Farmer · ${user.district}, ${user.state}`}
        {user.role === 'buyer' && `Buyer · ${user.orgName}`}
        {user.role === 'admin' && 'Administrator'}
      </p>
      {user.role === 'farmer' && <FarmerDashboard user={user} />}
      {user.role === 'buyer' && <BuyerDashboard />}
      {user.role === 'admin' && <AdminDashboard />}
    </>
  );
}
