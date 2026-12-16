// Bài test viết theo chữ tiếng Việt. Các test giả lập Chrome tự đặt ngôn ngữ qua makeFakeChrome;
// test chạy không có Chrome (phần lõi) thì đặt sẵn tiếng Việt ở đây.
(globalThis as any).chrome ??= { i18n: { getUILanguage: () => "vi" } };
// Không chạy phần tự khởi động của content script khi test.
(globalThis as any).__USAFE_TEST__ = true;
