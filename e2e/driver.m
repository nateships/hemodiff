// Send keys to the window of hemodiff. app.test.mjs loads this library in the
// program with DYLD_INSERT_LIBRARIES. A test needs no permission for
// accessibility then, and the keys take the same path as those of a person.
//
// HEMODIFF_KEYS has the keys, with a space between them: "alt+cmd+right cmd+s".
// The item "@name" waits until the current folder has a file with this name.
// The item "service:old.txt,new.txt" gives files to the service of Finder.
// The item "menu:N" selects item N of the app menu. The item ">name" waits for a
// message or the About panel, and writes its texts to a file.
//
// HEMODIFF_RELEASE is the answer of GitHub: "404", "200 v1.2.3", or "0" for no
// connection. No test uses the network.
#import <AppKit/AppKit.h>

static NSWindow *window(void) {
    for (NSWindow *w in NSApp.windows) if (w.delegate && w.isVisible && ![w isKindOfClass:NSPanel.class]) return w;
    return nil;
}

// Answer each request of the program with HEMODIFF_RELEASE.
@interface Answer : NSURLProtocol
@end
@implementation Answer
+ (BOOL)canInitWithRequest:(NSURLRequest *)request { return YES; }
+ (NSURLRequest *)canonicalRequestForRequest:(NSURLRequest *)request { return request; }
- (void)startLoading {
    NSArray<NSString *> *parts = [@(getenv("HEMODIFF_RELEASE") ?: "0") componentsSeparatedByString:@" "];
    NSURL *url = self.request.URL;
    if (parts[0].intValue == 0 || ![url.absoluteString isEqualToString:@"https://api.github.com/repos/nateships/hemodiff/releases/latest"]) {
        [self.client URLProtocol:self didFailWithError:[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorNotConnectedToInternet userInfo:nil]];
        return;
    }
    NSString *body = parts.count > 1 ? [NSString stringWithFormat:@"{\"tag_name\": \"%@\"}", parts[1]] : @"{}";
    NSHTTPURLResponse *response = [[NSHTTPURLResponse alloc] initWithURL:url statusCode:parts[0].intValue HTTPVersion:@"HTTP/1.1" headerFields:nil];
    [self.client URLProtocol:self didReceiveResponse:response cacheStoragePolicy:NSURLCacheStorageNotAllowed];
    [self.client URLProtocol:self didLoadData:[body dataUsingEncoding:NSUTF8StringEncoding]];
    [self.client URLProtocolDidFinishLoading:self];
}
- (void)stopLoading {}
@end

static void add_texts(NSView *view, NSMutableArray<NSString *> *texts) {
    if ([view isKindOfClass:NSTextField.class]) [texts addObject:((NSTextField *)view).stringValue];
    if ([view isKindOfClass:NSTextView.class]) [texts addObject:((NSTextView *)view).string];
    if ([view isKindOfClass:NSButton.class]) [texts addObject:[NSString stringWithFormat:@"[%@]", ((NSButton *)view).title]];
    for (NSView *child in view.subviews) add_texts(child, texts);
}

// The texts of the message above the window, or of the panel next to it.
static NSString *other_texts(void) {
    NSWindow *other = window().attachedSheet;
    for (NSWindow *w in NSApp.windows) if (!other && w.isVisible && [w isKindOfClass:NSPanel.class]) other = w;
    if (!other) return nil;
    NSMutableArray<NSString *> *texts = [NSMutableArray array];
    add_texts(other.contentView, texts);
    return [texts componentsJoinedByString:@"\n"];
}

@protocol Service
- (void)compareFiles:(NSPasteboard *)board userData:(NSString *)data error:(NSString **)error;
@end

// Do what macOS does when a person selects the service in Finder.
static void serve(NSArray<NSString *> *files) {
    NSPasteboard *board = [NSPasteboard pasteboardWithUniqueName];
    NSMutableArray<NSPasteboardItem *> *items = [NSMutableArray array];
    for (NSString *file in files) {
        NSPasteboardItem *item = [NSPasteboardItem new];
        [item setString:[NSURL fileURLWithPath:file].absoluteString forType:NSPasteboardTypeFileURL];
        [items addObject:item];
    }
    [board clearContents];
    [board writeObjects:items];
    NSString *error = nil;
    [(id<Service>)NSApp.servicesProvider compareFiles:board userData:nil error:&error];
    [board releaseGlobally];
}

static void press(NSString *name) {
    NSEventModifierFlags mods = 0;
    NSMutableArray<NSString *> *parts = [[name componentsSeparatedByString:@"+"] mutableCopy];
    NSString *key = parts.lastObject;
    [parts removeLastObject];
    if ([parts containsObject:@"cmd"]) mods |= NSEventModifierFlagCommand;
    if ([parts containsObject:@"alt"]) mods |= NSEventModifierFlagOption;
    if ([parts containsObject:@"shift"]) mods |= NSEventModifierFlagShift;
    // The text and the key code of each key that the tests use.
    NSDictionary<NSString *, NSArray *> *keys = @{
        @"left": @[@"\uF702", @123], @"right": @[@"\uF703", @124], @"down": @[@"\uF701", @125], @"up": @[@"\uF700", @126],
        @"1": @[@"1", @18], @"2": @[@"2", @19], @"3": @[@"3", @20], @"4": @[@"4", @21], @"space": @[@" ", @49], @"esc": @[@"\x1b", @53], @"plus": @[@"=", @24],
        @"e": @[@"e", @14], @"enter": @[@"\r", @36], @"l": @[@"l", @37], @"o": @[@"o", @31], @"s": @[@"s", @1], @"u": @[@"u", @32], @"w": @[@"w", @13], @"x": @[@"x", @7], @"z": @[@"z", @6],
    };
    NSArray *k = keys[key];
    if (!k) { fprintf(stderr, "driver: unknown key %s\n", key.UTF8String); exit(99); }
    if ([k[1] intValue] >= 123) mods |= NSEventModifierFlagFunction | NSEventModifierFlagNumericPad;
    NSEvent *e = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint modifierFlags:mods
        timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window().windowNumber context:nil
        characters:k[0] charactersIgnoringModifiers:k[0] isARepeat:NO keyCode:[k[1] unsignedShortValue]];
    [NSApp postEvent:e atStart:NO];
}

// Send one key, then wait for the program to do its work. The first key waits
// for the window and its menus. A new key window can lose a letter, so the key
// also waits until the window has the focus for a moment.
static int ready;
static void step(NSMutableArray<NSString *> *left) {
    if (left.count == 0) return;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 200 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        NSWindow *w = window();
        // Where macOS does not protect its own commands, they get this library
        // too, and it stops them. No test opens a second window from the first, so
        // the program with the window does not pass the library on.
        if (w) unsetenv("DYLD_INSERT_LIBRARIES");
        if ([left.firstObject hasPrefix:@"@"]) {
            if ([NSFileManager.defaultManager fileExistsAtPath:[left.firstObject substringFromIndex:1]]) [left removeObjectAtIndex:0];
        } else if ([left.firstObject hasPrefix:@">"]) {
            NSString *texts = other_texts();
            if (texts) {
                [texts writeToFile:[left.firstObject substringFromIndex:1] atomically:YES encoding:NSUTF8StringEncoding error:nil];
                if (w.attachedSheet) [w endSheet:w.attachedSheet returnCode:NSModalResponseCancel];
                for (NSWindow *p in NSApp.windows) if (p != w && [p isKindOfClass:NSPanel.class]) [p orderOut:nil];
                [left removeObjectAtIndex:0];
            }
        } else if (w && !w.isKeyWindow) {
            // Only the key window gets a key with the command key.
            [NSApp activateIgnoringOtherApps:YES];
            [w makeKeyAndOrderFront:nil];
            ready = 0;
        } else if (w && NSApp.mainMenu.numberOfItems > 3 && ready++ > 1) {
            if ([left.firstObject hasPrefix:@"menu:"]) [[NSApp.mainMenu itemAtIndex:0].submenu performActionForItemAtIndex:[left.firstObject substringFromIndex:5].integerValue];
            else if ([left.firstObject hasPrefix:@"service:"]) serve([[left.firstObject substringFromIndex:8] componentsSeparatedByString:@","]);
            else press(left.firstObject);
            [left removeObjectAtIndex:0];
        }
        step(left);
    });
}

__attribute__((constructor)) static void start(void) {
    const char *keys = getenv("HEMODIFF_KEYS");
    if (!keys) return;
    [NSURLProtocol registerClass:Answer.class];
    // A test waits 30 seconds at most. A window that stays longer takes the focus
    // from the tests after it.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 40 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ _exit(98); });
    step([[@(keys) componentsSeparatedByString:@" "] mutableCopy]);
}
