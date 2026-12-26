import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { ArticlePage } from "./pages/Article";
import { AssistantPage } from "./pages/Assistant";
import { ClaimsPage } from "./pages/Claims";
import { HomePage } from "./pages/Home";
import { LawDetailPage } from "./pages/LawDetail";
import { LawsPage } from "./pages/Laws";
import { NotFoundPage } from "./pages/NotFound";
import { QuizPage } from "./pages/Quiz";
import { SearchPage } from "./pages/Search";

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/laws" element={<LawsPage />} />
        <Route path="/laws/:id" element={<LawDetailPage />} />
        <Route path="/articles/:id" element={<ArticlePage />} />
        <Route path="/assistant" element={<AssistantPage />} />
        <Route path="/quiz" element={<QuizPage />} />
        <Route path="/claims" element={<ClaimsPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
