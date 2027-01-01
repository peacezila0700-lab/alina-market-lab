import React, { createContext, useContext } from 'react';
import { useAlinaWorkspace } from '../hooks/useAlinaWorkspace';

export type AlinaWorkspaceContextValue = ReturnType<typeof useAlinaWorkspace>;

const WorkspaceContext = createContext<AlinaWorkspaceContextValue | null>(null);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const workspace = useAlinaWorkspace();
  return <WorkspaceContext.Provider value={workspace}>{children}</WorkspaceContext.Provider>;
};

export function useWorkspace(): AlinaWorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
