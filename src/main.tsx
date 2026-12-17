import { createRoot } from 'react-dom/client';
import { Pipette } from 'lucide-react';
import { StudioBrand } from './components/StudioBrand';
import './studio.css';

const brand = document.getElementById('studio-brand-root');
if (brand) createRoot(brand).render(<StudioBrand />);

const eyedropperIcon = document.getElementById('eyedropper-icon');
if (eyedropperIcon) createRoot(eyedropperIcon).render(<Pipette size={19} />);
