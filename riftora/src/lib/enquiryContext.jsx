import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { navigate } from "./router.jsx";

const EnquiryContext = createContext(null);

/**
 * Shared "what is the customer asking about" state.
 * Experience cards / the modal call `startRequest(experience, mode)`, which
 * also routes to the Plan Your Getaway page; the form reads `selectedId` +
 * `mode` and may change them itself.
 */
export function EnquiryProvider({ children }) {
  const [selectedId, setSelectedId] = useState("");
  const [mode, setMode] = useState("enquiry"); // "enquiry" | "booking"
  // Bumped on every external request so the form can react (focus) even if
  // the same experience is chosen twice.
  const [requestKey, setRequestKey] = useState(0);

  const startRequest = useCallback((experience, nextMode = "enquiry") => {
    setSelectedId(experience?.id ?? "");
    setMode(nextMode);
    setRequestKey((k) => k + 1);
    // The form lives on its own page.
    navigate("/plan");
  }, []);

  const value = useMemo(
    () => ({ selectedId, setSelectedId, mode, setMode, requestKey, startRequest }),
    [selectedId, mode, requestKey, startRequest],
  );

  return <EnquiryContext.Provider value={value}>{children}</EnquiryContext.Provider>;
}

export function useEnquiry() {
  const ctx = useContext(EnquiryContext);
  if (!ctx) throw new Error("useEnquiry must be used inside <EnquiryProvider>");
  return ctx;
}
