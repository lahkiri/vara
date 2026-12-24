package org.chromium.support_lib_boundary;

import java.lang.reflect.InvocationHandler;

/**
 * The engine's own published way in for libraries (what androidx.webkit is built on), cut down to the one thing VARA
 * asks of it. The engine finds it by this name and these types, so neither may change (proguard-rules.pro keeps them).
 */
public interface WebViewProviderFactoryBoundaryInterface {
    InvocationHandler getProxyController();
}
