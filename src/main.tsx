import { createRoot } from 'react-dom/client';
import { Pipette } from 'lucide-react';
import { StudioBrand } from './components/StudioBrand';
import { ExportMenu } from './components/ExportMenu';
import { RigDialog } from './components/RigDialog';
import './studio.css';

const brand = document.getElementById('studio-brand-root');
if (brand) createRoot(brand).render(<StudioBrand />);

const eyedropperIcon = document.getElementById('eyedropper-icon');
if (eyedropperIcon) createRoot(eyedropperIcon).render(<Pipette size={19} />);

const exportMenu = document.getElementById('export-menu-root');
if (exportMenu) createRoot(exportMenu).render(<ExportMenu />);

const pointRig = document.getElementById('point-rig-root');
if (pointRig) createRoot(pointRig).render(<RigDialog />);
