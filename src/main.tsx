import { createRoot } from 'react-dom/client';
import { StudioBrand } from './components/StudioBrand';
import './studio.css';

const brand = document.getElementById('studio-brand-root');
if (brand) createRoot(brand).render(<StudioBrand />);
