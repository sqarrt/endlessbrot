#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shlobj.h>
#include <dwmapi.h>
#include <wrl.h>
#include <WebView2.h>
#include <string>

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;

namespace {
constexpr wchar_t title[] = L"Endlessbrot by sqarrt";
std::wstring preferences;
bool languageCode(const wchar_t* code) {
    return code && wcslen(code)==2 && code[0]>=L'a' && code[0]<=L'z' &&
        code[1]>=L'a' && code[1]<=L'z';
}
HWND window;
ComPtr<ICoreWebView2Controller> controller;
ComPtr<ICoreWebView2> web;
bool testing = false;
bool fullscreen = false;
WINDOWPLACEMENT placement{sizeof(placement)};

std::wstring resource(int id) {
    auto info = FindResourceW(nullptr, MAKEINTRESOURCEW(id), RT_RCDATA);
    if (!info) return {};
    auto data = static_cast<const char*>(LockResource(LoadResource(nullptr, info)));
    int bytes = static_cast<int>(SizeofResource(nullptr, info));
    int length = MultiByteToWideChar(CP_UTF8, 0, data, bytes, nullptr, 0);
    std::wstring out(length, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, data, bytes, out.data(), length);
    return out;
}

void fail(HRESULT error) {
    if (!testing) {
        wchar_t message[320];
        swprintf_s(message, L"WebView2 could not start (0x%08lX).\n"
            L"Open Mandelbrot.html in Edge or Chrome.", static_cast<unsigned long>(error));
        MessageBoxW(window, message, title, MB_ICONERROR);
    }
    PostQuitMessage(1);
}

void fit() {
    if (!controller) return;
    RECT rect{};
    GetClientRect(window, &rect);
    controller->put_Bounds(rect);
}

void setFullscreen(bool on) {
    if (fullscreen == on) return;
    fullscreen = on;
    constexpr UINT flags = SWP_FRAMECHANGED | SWP_NOZORDER | SWP_NOOWNERZORDER;
    auto style = GetWindowLongPtrW(window, GWL_STYLE);
    if (on) {
        GetWindowPlacement(window, &placement);
        MONITORINFO info{sizeof(info)};
        GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &info);
        auto r = info.rcMonitor;
        SetWindowLongPtrW(window, GWL_STYLE, style & ~WS_OVERLAPPEDWINDOW);
        SetWindowPos(window, nullptr, r.left, r.top, r.right - r.left, r.bottom - r.top, flags);
    } else {
        SetWindowLongPtrW(window, GWL_STYLE, style | WS_OVERLAPPEDWINDOW);
        SetWindowPlacement(window, &placement);
        SetWindowPos(window, nullptr, 0, 0, 0, 0, flags | SWP_NOMOVE | SWP_NOSIZE);
    }
}

LRESULT CALLBACK handle(HWND hwnd, UINT msg, WPARAM w, LPARAM l) {
    switch (msg) {
        case WM_SIZE:
            if (controller) controller->put_IsVisible(w != SIZE_MINIMIZED);
            if (w != SIZE_MINIMIZED) fit();
            return 0;
        case WM_MOVE:
            if (controller) controller->NotifyParentWindowPositionChanged();
            break;
        case WM_SETFOCUS:
            if (controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            return 0;
        case WM_DPICHANGED: {
            const auto r = reinterpret_cast<RECT*>(l);
            SetWindowPos(hwnd, nullptr, r->left, r->top, r->right - r->left,
                         r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE);
            return 0;
        }
        case WM_GETMINMAXINFO:
            reinterpret_cast<MINMAXINFO*>(l)->ptMinTrackSize = {400, 280};
            return 0;
        case WM_TIMER:
            if (testing) PostQuitMessage(3);
            return 0;
        case WM_DESTROY:
            PostQuitMessage(0);
            return 0;
    }
    return DefWindowProcW(hwnd, msg, w, l);
}

HRESULT ready(HRESULT hr, ICoreWebView2Controller* view) {
    if (FAILED(hr) || !view) { fail(hr); return S_OK; }
    controller = view;
    ComPtr<ICoreWebView2Controller2> view2;
    if (SUCCEEDED(controller.As(&view2))) view2->put_DefaultBackgroundColor({255, 2, 4, 8});
    fit();
    hr = controller->get_CoreWebView2(&web);
    if (FAILED(hr)) { fail(hr); return S_OK; }
    ComPtr<ICoreWebView2Settings> settings;
    web->get_Settings(&settings);
    settings->put_IsStatusBarEnabled(FALSE);
    settings->put_AreDefaultContextMenusEnabled(FALSE);
    settings->put_IsZoomControlEnabled(FALSE);
    settings->put_AreHostObjectsAllowed(FALSE);
    EventRegistrationToken token{};
    web->add_ContainsFullScreenElementChanged(
        Callback<ICoreWebView2ContainsFullScreenElementChangedEventHandler>(
            [](ICoreWebView2* sender, IUnknown*) -> HRESULT {
                BOOL on = FALSE;
                sender->get_ContainsFullScreenElement(&on);
                setFullscreen(on != FALSE);
                return S_OK;
            }).Get(), &token);
    if (testing) {
        // Check the actual embedded renderer and read a deep frame back from
        // the GPU without showing a test window on the user's desktop.
        web->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>(
            [](ICoreWebView2* sender, ICoreWebView2NavigationCompletedEventArgs*) -> HRESULT {
                return sender->ExecuteScript(LR"js(
                    (() => {
                      const camera = new Pilot.Camera(Director.pick(10));
                      for (let i=0; i<20; i++) camera.double();
                      camera.jump(4096, true);
                      const z = Position.decode(Position.encode(camera,.375,.5,0)).zoom;
                      const gl = renderer.gl;
                      renderer.draw(z, .375, 0, 1);
                      const p = new Uint8Array(gl.canvas.width*gl.canvas.height*4);
                      gl.readPixels(0,0,gl.canvas.width,gl.canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,p);
                      return !document.getElementById("error").textContent &&
                        gl.getError() === 0 && p.some((v,i) => i%4===0 && v>90);
                    })()
                )js", Callback<ICoreWebView2ExecuteScriptCompletedHandler>(
                    [](HRESULT result, LPCWSTR value) -> HRESULT {
                        PostQuitMessage(SUCCEEDED(result) && value && !wcscmp(value,L"true") ? 0 : 2);
                        return S_OK;
                    }).Get());
            }).Get(), &token);
    } else {
        controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    }
    auto html = resource(101);
    // NavigateToString uses an opaque origin without persistent localStorage.
    if (!testing) {
        wchar_t language[8]{};
        GetPrivateProfileStringW(L"UI", L"Language", L"en", language, 8, preferences.c_str());
        const auto body = html.find(L"<body ");
        if (body != std::wstring::npos && languageCode(language)) {
            html.insert(body+6, std::wstring(L"data-language=\"")+language+L"\" ");
        }
        web->add_WebMessageReceived(Callback<ICoreWebView2WebMessageReceivedEventHandler>(
            [](ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs* args) -> HRESULT {
                LPWSTR code = nullptr;
                if (SUCCEEDED(args->TryGetWebMessageAsString(&code)) && languageCode(code)) {
                    WritePrivateProfileStringW(L"UI", L"Language", code, preferences.c_str());
                }
                CoTaskMemFree(code);
                return S_OK;
            }).Get(), &token);
    }
    hr = web->NavigateToString(html.c_str());
    if (FAILED(hr)) fail(hr);
    return S_OK;
}

HRESULT environmentReady(HRESULT hr, ICoreWebView2Environment* env) {
    if (FAILED(hr) || !env) { fail(hr); return S_OK; }
    hr = env->CreateCoreWebView2Controller(window,
        Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(ready).Get());
    if (FAILED(hr)) fail(hr);
    return S_OK;
}
} // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR args, int show) {
    testing = !wcscmp(args, L"--self-test");
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) return 1;
    WNDCLASSW cls{};
    cls.lpfnWndProc = handle;
    cls.hInstance = instance;
    cls.lpszClassName = L"MandelbrotInfinityWindow";
    cls.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(1));
    cls.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    cls.hbrBackground = static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH));
    RegisterClassW(&cls);
    RECT work{};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &work, 0);
    int width = testing ? 640 : (work.right - work.left) * 4 / 5;
    int height = testing ? 400 : (work.bottom - work.top) * 4 / 5;
    window = CreateWindowW(cls.lpszClassName, title, WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
        (work.left + work.right - width) / 2, (work.top + work.bottom - height) / 2,
        width, height, nullptr, nullptr, instance, nullptr);
    if (!window) return 1;
    BOOL dark = TRUE;
    DwmSetWindowAttribute(window, DWMWA_USE_IMMERSIVE_DARK_MODE, &dark, sizeof(dark));
    if (testing) SetTimer(window, 1, 30000, nullptr);
    else ShowWindow(window, show);
    PWSTR local = nullptr;
    if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &local))) return 1;
    const auto profile = std::wstring(local) + L"\\MandelbrotInfinity\\WebView2";
    preferences = std::wstring(local) + L"\\MandelbrotInfinity\\settings.ini";
    CoTaskMemFree(local);
    auto hr = CreateCoreWebView2EnvironmentWithOptions(nullptr, profile.c_str(), nullptr,
        Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(environmentReady).Get());
    if (FAILED(hr)) fail(hr);
    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    if (controller) controller->Close();
    web.Reset();
    controller.Reset();
    CoUninitialize();
    return static_cast<int>(msg.wParam);
}
