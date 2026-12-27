// See shell.h. Each function runs on the main thread.
#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#include <fcntl.h>
#include <unistd.h>
#include "shell.h"

@interface HemoEvent : NSObject
@property uint32_t kind;
@property float x;
@property(strong) NSData *paths;
@end
@implementation HemoEvent
@end

static NSMutableArray<HemoEvent *> *g_events;
static NSData *g_paths;
static int g_pipe[2] = {-1, -1};

static void post_data(uint32_t kind, float x, NSData *data) {
    HemoEvent *event = [HemoEvent new];
    event.kind = kind;
    event.x = x;
    event.paths = data;
    [g_events addObject:event];
    // The byte wakes the window loop. A full pipe already has a byte that does.
    ssize_t n = write(g_pipe[1], "", 1);
    (void)n;
}

void hemodiff_shell_post(uint32_t kind, NSData *data) { post_data(kind, 0, data); }

void hemodiff_shell_answer(uint32_t status, NSData *tag) { post_data(HEMO_ANSWER, status, tag); }

static void post(uint32_t kind, float x, NSArray<NSURL *> *urls) {
    NSMutableData *paths = [NSMutableData data];
    for (NSURL *url in urls) {
        if (!url.isFileURL) continue;
        if (paths.length > 0) [paths appendBytes:"" length:1];
        const char *path = url.fileSystemRepresentation;
        [paths appendBytes:path length:strlen(path)];
    }
    HemoEvent *last = g_events.lastObject;
    // Only the last place of a drag is important.
    if (kind == HEMO_DRAG && last.kind == HEMO_DRAG) { last.x = x; return; }
    if (kind == HEMO_PINCH && last.kind == HEMO_PINCH) { last.x += x; return; }
    post_data(kind, x, paths);
}

@interface HemoMenu : NSObject
@end
@implementation HemoMenu
- (void)choose:(NSMenuItem *)item { post((uint32_t)item.tag, item.state == NSControlStateValueOn ? 0 : 1, nil); }
- (void)font:(NSMenuItem *)item {
    post_data(HEMO_FONT, 0, [(NSString *)item.representedObject dataUsingEncoding:NSUTF8StringEncoding]);
}
- (void)language:(NSMenuItem *)item { post(HEMO_LANGUAGE, item.tag, nil); }
- (void)observeValueForKeyPath:(NSString *)path ofObject:(id)object change:(NSDictionary *)change context:(void *)context {
    post(HEMO_LOOK, hemodiff_shell_dark() ? 1 : 0, nil);
}
@end

// The service in the context menu of Finder. scripts/bundle.sh has its name.
@interface HemoService : NSObject
@end
@implementation HemoService
- (void)compareFiles:(NSPasteboard *)board userData:(NSString *)data error:(NSString **)error {
    post(HEMO_FILES, 0, [board readObjectsForClasses:@[ NSURL.class ] options:@{NSPasteboardURLReadingFileURLsOnlyKey : @YES}]);
    // Finder stays in front after a service, but not after Open With.
    [NSApp activateIgnoringOtherApps:YES];
}
@end

static HemoMenu *g_menu;
static HemoService *g_service;
static NSMenuItem *g_wrap, *g_space, *g_collapse, *g_invisibles;

static NSArray<NSURL *> *dropped(id<NSDraggingInfo> info) {
    return [info.draggingPasteboard readObjectsForClasses:@[ NSURL.class ]
                                                  options:@{NSPasteboardURLReadingFileURLsOnlyKey : @YES}];
}

static float place(id<NSDraggingInfo> info) {
    CGFloat width = info.draggingDestinationWindow.contentView.bounds.size.width;
    return width > 0 ? (float)(info.draggingLocation.x / width) : 0;
}

// A window sends the drags to its delegate. The delegate is an object of the
// toolkit, so these functions become methods of its class.
static NSDragOperation drag_moved(id self, SEL cmd, id<NSDraggingInfo> info) {
    post(HEMO_DRAG, place(info), nil);
    return NSDragOperationCopy;
}
static void drag_left(id self, SEL cmd, id<NSDraggingInfo> info) { post(HEMO_DRAG_END, 0, nil); }
static BOOL drag_accepted(id self, SEL cmd, id<NSDraggingInfo> info) { return YES; }
static BOOL drag_dropped(id self, SEL cmd, id<NSDraggingInfo> info) {
    NSArray<NSURL *> *urls = dropped(info);
    post(HEMO_DROP, place(info), urls);
    return urls.count > 0;
}

static void open_urls(id self, SEL cmd, NSApplication *app, NSArray<NSURL *> *urls) { post(HEMO_FILES, 0, urls); }

static NSMenuItem *add_item(NSMenu *menu, NSString *title, uint32_t kind, NSString *key, NSEventModifierFlags mods) {
    NSMenuItem *item = [menu addItemWithTitle:title action:@selector(choose:) keyEquivalent:key];
    item.target = g_menu;
    item.tag = kind;
    item.keyEquivalentModifierMask = mods;
    return item;
}

static void add_menu(NSMenu *menu, NSInteger at) {
    NSMenuItem *top = [NSMenuItem new];
    top.submenu = menu;
    NSMenu *bar = NSApp.mainMenu;
    [bar insertItem:top atIndex:MIN(at, bar.numberOfItems)];
}

static void install_file_menu(void) {
    NSMenu *menu = [[NSMenu alloc] initWithTitle:@"File"];
    NSEventModifierFlags cmd = NSEventModifierFlagCommand;
    add_item(menu, @"New Window", HEMO_NEW, @"n", cmd);
    add_item(menu, @"Open…", HEMO_OPEN, @"o", cmd);
    add_item(menu, @"Open Git Repository…", HEMO_OPEN_GIT, @"o", cmd | NSEventModifierFlagShift);
    [menu addItem:NSMenuItem.separatorItem];
    add_item(menu, @"Save", HEMO_SAVE, @"s", cmd);
    add_item(menu, @"Open in Editor", HEMO_EDIT, @"o", cmd | NSEventModifierFlagOption);
    add_menu(menu, 1);
}

static void install_app_items(void) {
    NSMenu *menu = [NSApp.mainMenu itemAtIndex:0].submenu;
    // The toolkit uses the title of the window as the name of the app.
    for (NSMenuItem *old in menu.itemArray) {
        if (old.action == @selector(hide:)) old.title = @"Hide hemodiff";
        if ([old.keyEquivalent isEqualToString:@"q"]) old.title = @"Quit hemodiff";
    }
    NSArray<NSMenuItem *> *others = menu.itemArray;
    [menu removeAllItems];
    add_item(menu, @"About hemodiff", HEMO_ABOUT, @"", 0);
    add_item(menu, @"Check for Updates…", HEMO_CHECK, @"", 0);
    [menu addItem:NSMenuItem.separatorItem];
    add_item(menu, @"Settings…", HEMO_SETTINGS, @",", NSEventModifierFlagCommand);
    [menu addItem:NSMenuItem.separatorItem];
    for (NSMenuItem *item in others) [menu addItem:item];
}

// The toolkit has a View menu. These items go before its own items.
static void install_view_items(void) {
    NSMenu *view = [NSApp.mainMenu itemWithTitle:@"View"].submenu;
    for (NSMenuItem *top in NSApp.mainMenu.itemArray) {
        if ([top.submenu.title isEqualToString:@"View"]) view = top.submenu;
    }
    if (view == nil) return;
    NSArray<NSMenuItem *> *old = view.itemArray;
    [view removeAllItems];
    NSEventModifierFlags cmd = NSEventModifierFlagCommand;
    add_item(view, @"Bigger", HEMO_BIGGER, @"+", cmd);
    // ⌘+ is ⌘= on a keyboard where + needs the Shift key.
    NSMenuItem *equal = add_item(view, @"Bigger", HEMO_BIGGER, @"=", cmd);
    equal.hidden = YES;
    equal.allowsKeyEquivalentWhenHidden = YES;
    add_item(view, @"Smaller", HEMO_SMALLER, @"-", cmd);
    add_item(view, @"Actual Size", HEMO_NORMAL, @"0", cmd);
    [view addItem:NSMenuItem.separatorItem];
    g_wrap = add_item(view, @"Wrap Lines", HEMO_WRAP, @"l", cmd | NSEventModifierFlagOption);
    g_collapse = add_item(view, @"Collapse Unchanged Lines", HEMO_COLLAPSE, @"u", cmd | NSEventModifierFlagOption);
    g_invisibles = add_item(view, @"Show Invisibles", HEMO_INVISIBLES, @"p", cmd | NSEventModifierFlagOption);
    g_space = add_item(view, @"Ignore White Space", HEMO_SPACE, @"i", cmd | NSEventModifierFlagOption);
    add_item(view, @"Compare by Meaning", HEMO_MEANING, @"e", cmd | NSEventModifierFlagOption);
    [view addItem:NSMenuItem.separatorItem];
    for (NSMenuItem *item in old) [view addItem:item];
}

static NSString *arrow(unichar key) { return [NSString stringWithCharacters:&key length:1]; }

static void install_compare_menu(void) {
    NSMenu *menu = [[NSMenu alloc] initWithTitle:@"Compare"];
    NSEventModifierFlags cmd = NSEventModifierFlagCommand;
    NSEventModifierFlags both = cmd | NSEventModifierFlagOption;
    add_item(menu, @"Next Change", HEMO_NEXT, arrow(NSDownArrowFunctionKey), both);
    add_item(menu, @"Previous Change", HEMO_PREVIOUS, arrow(NSUpArrowFunctionKey), both);
    [menu addItem:NSMenuItem.separatorItem];
    add_item(menu, @"Copy to the Right", HEMO_COPY_RIGHT, arrow(NSRightArrowFunctionKey), both);
    add_item(menu, @"Copy to the Left", HEMO_COPY_LEFT, arrow(NSLeftArrowFunctionKey), both);
    add_item(menu, @"Swap Sides", HEMO_SWAP, @"s", both);
    [menu addItem:NSMenuItem.separatorItem];
    add_item(menu, @"Copy Change as Patch", HEMO_PATCH, @"c", both);
    add_item(menu, @"Copy All Changes as Patch", HEMO_PATCH_ALL, @"c", both | NSEventModifierFlagShift);
    [menu addItem:NSMenuItem.separatorItem];
    add_item(menu, @"Find and Replace…", HEMO_FIND, @"f", cmd);
    add_item(menu, @"Find Next", HEMO_FIND_NEXT, @"g", cmd);
    add_item(menu, @"Find Previous", HEMO_FIND_PREVIOUS, @"g", cmd | NSEventModifierFlagShift);
    add_item(menu, @"Go to Line…", HEMO_LINE, @"l", cmd);
    add_menu(menu, 4);
}

uint32_t hemodiff_shell_window(void) { return 1; }

bool hemodiff_shell_pick(uint32_t kind, const uint8_t *title, uint64_t title_len, const uint8_t *folder, uint64_t folder_len,
                         const uint8_t *name, uint64_t name_len) {
    return false;
}

int32_t hemodiff_shell_prepare(void) {
    if (pipe(g_pipe) != 0) return -1;
    for (int i = 0; i < 2; i++) {
        fcntl(g_pipe[i], F_SETFL, O_NONBLOCK);
        fcntl(g_pipe[i], F_SETFD, FD_CLOEXEC);
    }
    g_events = [NSMutableArray array];
    // The toolkit makes an object of this class and starts the app in one step,
    // and Finder sends its files during that step.
    Class app = objc_getClass("UiAppDelegate");
    if (app != Nil) class_addMethod(app, @selector(application:openURLs:), (IMP)open_urls, "v@:@@");
    return g_pipe[0];
}

void hemodiff_shell_install(void) {
    if (g_events == nil) return;
    g_menu = [HemoMenu new];
    install_file_menu();
    install_app_items();
    install_view_items();
    install_compare_menu();
    // The toolkit has no event for two fingers on the trackpad.
    [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskMagnify handler:^NSEvent *(NSEvent *event) {
        post(HEMO_PINCH, (float)event.magnification, nil);
        return event;
    }];
    // macOS starts the app for a service, and waits until this is set.
    g_service = [HemoService new];
    NSApp.servicesProvider = g_service;
    [NSApp addObserver:g_menu forKeyPath:@"effectiveAppearance" options:0 context:nil];
    for (NSWindow *window in NSApp.windows) {
        if (window.delegate == nil) continue;
        Class c = [(id)window.delegate class];
        class_addMethod(c, @selector(draggingEntered:), (IMP)drag_moved, "Q@:@");
        class_addMethod(c, @selector(draggingUpdated:), (IMP)drag_moved, "Q@:@");
        class_addMethod(c, @selector(draggingExited:), (IMP)drag_left, "v@:@");
        class_addMethod(c, @selector(prepareForDragOperation:), (IMP)drag_accepted, "B@:@");
        class_addMethod(c, @selector(performDragOperation:), (IMP)drag_dropped, "B@:@");
        [window registerForDraggedTypes:@[ NSPasteboardTypeFileURL ]];
    }
}

uint32_t hemodiff_shell_next(float *x, uint64_t *len) {
    if (g_events == nil) return 0;
    char bytes[64];
    while (read(g_pipe[0], bytes, sizeof bytes) > 0) {}
    HemoEvent *event = g_events.firstObject;
    if (event == nil) return 0;
    [g_events removeObjectAtIndex:0];
    g_paths = event.paths;
    *x = event.x;
    *len = g_paths.length;
    return event.kind;
}

uint64_t hemodiff_shell_paths(uint8_t *out, uint64_t cap) {
    if (g_paths.length > cap) return 0;
    [g_paths getBytes:out length:g_paths.length];
    return g_paths.length;
}

bool hemodiff_shell_dark(void) {
    return [[NSUserDefaults.standardUserDefaults stringForKey:@"AppleInterfaceStyle"] isEqualToString:@"Dark"];
}

void hemodiff_shell_state(bool wrap, bool space, bool collapse, bool invisibles) {
    g_wrap.state = wrap ? NSControlStateValueOn : NSControlStateValueOff;
    g_space.state = space ? NSControlStateValueOn : NSControlStateValueOff;
    g_collapse.state = collapse ? NSControlStateValueOn : NSControlStateValueOff;
    g_invisibles.state = invisibles ? NSControlStateValueOn : NSControlStateValueOff;
}

static void add_font(NSMenu *menu, NSString *title, NSString *family, NSString *used) {
    NSMenuItem *item = [menu addItemWithTitle:title action:@selector(font:) keyEquivalent:@""];
    item.target = g_menu;
    item.representedObject = family;
    if ([family isEqualToString:used]) item.state = NSControlStateValueOn;
    NSFont *font = [NSFont fontWithName:family size:13];
    if (font != nil) item.attributedTitle = [[NSAttributedString alloc] initWithString:title attributes:@{NSFontAttributeName : font}];
}

void hemodiff_shell_fonts(const uint8_t *name, uint64_t len) {
    NSString *used = [[NSString alloc] initWithBytes:name length:len encoding:NSUTF8StringEncoding];
    NSMutableSet<NSString *> *families = [NSMutableSet set];
    for (NSString *font in [NSFontManager.sharedFontManager availableFontNamesWithTraits:NSFixedPitchFontMask]) {
        NSString *family = [NSFont fontWithName:font size:13].familyName;
        // The name of a private font starts with a period.
        if (family != nil && ![family hasPrefix:@"."]) [families addObject:family];
    }
    NSMenu *menu = [[NSMenu alloc] initWithTitle:@"Font"];
    add_font(menu, @"System", @"", used);
    [menu addItem:NSMenuItem.separatorItem];
    for (NSString *family in [families.allObjects sortedArrayUsingSelector:@selector(localizedCaseInsensitiveCompare:)]) {
        add_font(menu, family, family, used);
    }
    [menu popUpMenuPositioningItem:nil atLocation:NSEvent.mouseLocation inView:nil];
}

void hemodiff_shell_languages(const uint8_t *names, uint64_t len, uint32_t used) {
    NSString *list = [[NSString alloc] initWithBytes:names length:len encoding:NSUTF8StringEncoding];
    NSMenu *menu = [[NSMenu alloc] initWithTitle:@"Language"];
    NSInteger i = 0;
    for (NSString *name in [list componentsSeparatedByString:@"\n"]) {
        NSMenuItem *item = [menu addItemWithTitle:name action:@selector(language:) keyEquivalent:@""];
        item.target = g_menu;
        item.tag = i;
        item.state = i == used ? NSControlStateValueOn : NSControlStateValueOff;
        if (i++ == 0) [menu addItem:NSMenuItem.separatorItem];
    }
    [menu popUpMenuPositioningItem:nil atLocation:NSEvent.mouseLocation inView:nil];
}
