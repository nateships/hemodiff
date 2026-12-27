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
    HemoEvent *event = [HemoEvent new];
    event.kind = kind;
    event.x = x;
    event.paths = paths;
    [g_events addObject:event];
    // The byte wakes the window loop. A full pipe already has a byte that does.
    ssize_t n = write(g_pipe[1], "", 1);
    (void)n;
}

@interface HemoMenu : NSObject
@end
@implementation HemoMenu
- (void)choose:(NSMenuItem *)item { post((uint32_t)item.tag, 0, nil); }
@end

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

static void add_item(NSMenu *menu, HemoMenu *target, NSString *title, uint32_t kind, NSString *key, NSEventModifierFlags mods) {
    NSMenuItem *item = [menu addItemWithTitle:title action:@selector(choose:) keyEquivalent:key];
    item.target = target;
    item.tag = kind;
    item.keyEquivalentModifierMask = mods;
}

static void install_menu(void) {
    static HemoMenu *target;
    target = [HemoMenu new];
    NSMenu *menu = [[NSMenu alloc] initWithTitle:@"File"];
    NSEventModifierFlags cmd = NSEventModifierFlagCommand;
    add_item(menu, target, @"New Window", HEMO_NEW, @"n", cmd);
    add_item(menu, target, @"Open…", HEMO_OPEN, @"o", cmd);
    add_item(menu, target, @"Open Git Repository…", HEMO_OPEN_GIT, @"o", cmd | NSEventModifierFlagShift);
    [menu addItem:NSMenuItem.separatorItem];
    add_item(menu, target, @"Save", HEMO_SAVE, @"s", cmd);
    NSMenuItem *top = [NSMenuItem new];
    top.submenu = menu;
    NSMenu *bar = NSApp.mainMenu;
    [bar insertItem:top atIndex:MIN(1, bar.numberOfItems)];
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
    install_menu();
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
