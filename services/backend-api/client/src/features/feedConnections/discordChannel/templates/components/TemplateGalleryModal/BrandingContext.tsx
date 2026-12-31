import {
  ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Branding } from "./types";

interface BrandingContextProps {
  displayName: string;
  setDisplayName: (value: string) => void;
  avatarUrl: string;
  setAvatarUrl: (value: string) => void;
  isDisabled: boolean;
  disabledReason?: string;
  hasBrandingValues: boolean;
  getBranding: () => Branding | undefined;
}

const BrandingContext = createContext<BrandingContextProps>({
  displayName: "",
  setDisplayName: () => {},
  avatarUrl: "",
  setAvatarUrl: () => {},
  isDisabled: false,
  disabledReason: undefined,
  hasBrandingValues: false,
  getBranding: () => undefined,
});

interface BrandingProviderProps {
  children: ReactNode;
  disabledReason?: string;
  isOpen: boolean;
}

export const BrandingProvider = ({ children, disabledReason, isOpen }: BrandingProviderProps) => {
  const [displayName, setDisplayName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");

  const isDisabled = !!disabledReason;
  const hasBrandingValues = !isDisabled && !!displayName.trim();

  useEffect(() => {
    if (isDisabled) {
      setDisplayName("");
      setAvatarUrl("");
    }
  }, [isDisabled]);

  useEffect(() => {
    if (!isOpen) {
      setDisplayName("");
      setAvatarUrl("");
    }
  }, [isOpen]);

  const getBranding = useCallback((): Branding | undefined => {
    if (isDisabled) return undefined;

    return {
      name: displayName,
      iconUrl: avatarUrl || undefined,
    };
  }, [isDisabled, displayName, avatarUrl]);

  const value: BrandingContextProps = useMemo(
    () => ({
      displayName,
      setDisplayName,
      avatarUrl,
      setAvatarUrl,
      isDisabled,
      disabledReason,
      hasBrandingValues,
      getBranding,
    }),
    [displayName, avatarUrl, isDisabled, disabledReason, hasBrandingValues, getBranding],
  );

  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
};

export const useBrandingContext = () => useContext(BrandingContext);
