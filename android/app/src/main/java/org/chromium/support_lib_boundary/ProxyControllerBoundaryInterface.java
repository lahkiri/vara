package org.chromium.support_lib_boundary;

import java.util.concurrent.Executor;

/** See {@link WebViewProviderFactoryBoundaryInterface}. */
public interface ProxyControllerBoundaryInterface {
    void setProxyOverride(String[][] proxyRules, String[] bypassRules, Runnable listener, Executor executor);
}
