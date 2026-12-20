import React, { createContext, useContext } from 'react';

interface DisplaySettings {
  showLabels: boolean;
}

export const DisplaySettingsContext = createContext<DisplaySettings>({
  showLabels: true,
});

export const useDisplaySettings = (): DisplaySettings => useContext(DisplaySettingsContext);

export const DisplaySettingsProvider: React.FC<{
  showLabels: boolean;
  children: React.ReactNode;
}> = ({ showLabels, children }) => (
  <DisplaySettingsContext.Provider value={{ showLabels }}>
    {children}
  </DisplaySettingsContext.Provider>
);
