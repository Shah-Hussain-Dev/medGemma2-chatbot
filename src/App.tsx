import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { MainLayout } from '@/src/components/layout/MainLayout';
import { TooltipProvider } from '@/src/components/ui/tooltip';
import { ChatPage } from '@/src/pages/ChatPage';
import { HistoryPage } from '@/src/pages/HistoryPage';
import { HomePage } from '@/src/pages/HomePage';
import { SettingsPage } from '@/src/pages/SettingsPage';
import { XrayStudioPage } from '@/src/pages/XrayStudioPage';

export default function App() {
  return (
    <BrowserRouter>
      <TooltipProvider delayDuration={250}>
        <MainLayout>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/chat/:conversationId" element={<ChatPage />} />
            <Route path="/xray-studio" element={<XrayStudioPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/reports" element={<HistoryPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </MainLayout>
        <Toaster
          position="bottom-right"
          toastOptions={{
            className: 'font-sans text-xs',
          }}
        />
      </TooltipProvider>
    </BrowserRouter>
  );
}
