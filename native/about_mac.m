// About hemodiff and Check for Updates in the app menu. See shell.h.
#import <AppKit/AppKit.h>
#include "shell.h"

static NSString *const SITE = @"https://hemodiff.nateships.dev";
static NSString *const GITHUB = @"https://github.com/nateships/hemodiff";
static NSString *const NEWEST = @"https://api.github.com/repos/nateships/hemodiff/releases/latest";

static NSString *text_of(const uint8_t *bytes, uint64_t len) {
    return [[NSString alloc] initWithBytes:bytes length:len encoding:NSUTF8StringEncoding];
}

void hemodiff_shell_about(const uint8_t *version, uint64_t len) {
    NSMutableParagraphStyle *middle = [NSMutableParagraphStyle new];
    middle.alignment = NSTextAlignmentCenter;
    middle.lineSpacing = 4;
    NSDictionary *plain = @{
        NSFontAttributeName : [NSFont systemFontOfSize:12],
        NSForegroundColorAttributeName : NSColor.secondaryLabelColor,
        NSParagraphStyleAttributeName : middle,
    };
    NSMutableAttributedString *credits = [NSMutableAttributedString new];
    void (^add)(NSString *, NSString *) = ^(NSString *text, NSString *link) {
        NSMutableDictionary *look = [plain mutableCopy];
        if (link != nil) look[NSLinkAttributeName] = [NSURL URLWithString:link];
        [credits appendAttributedString:[[NSAttributedString alloc] initWithString:text attributes:look]];
    };
    add(@"Diff anything.\nWritten in ", nil);
    add(@"Blood", @"https://blood-lang.org");
    add(@"\n", nil);
    add(@"Website", SITE);
    add(@"  ·  ", nil);
    add(@"GitHub", GITHUB);
    add(@"  ·  ", nil);
    add(@"GPL-3.0 license", [GITHUB stringByAppendingString:@"/blob/main/LICENSE"]);
    // The development app has a different name. A program that is not in an app has none.
    NSString *name = [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleName"] ?: @"hemodiff";
    // An empty build number, because it is the same as the version.
    [NSApp orderFrontStandardAboutPanelWithOptions:@{
        NSAboutPanelOptionApplicationName : name,
        NSAboutPanelOptionApplicationVersion : text_of(version, len),
        NSAboutPanelOptionVersion : @"",
        NSAboutPanelOptionCredits : credits,
    }];
}

void hemodiff_shell_check(void) {
    static bool busy;
    if (busy) return;
    busy = true;
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:NEWEST]
                                                           cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                       timeoutInterval:10];
    [request setValue:@"application/vnd.github+json" forHTTPHeaderField:@"Accept"];
    [[NSURLSession.sharedSession dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        uint32_t status = error == nil ? (uint32_t)((NSHTTPURLResponse *)response).statusCode : 0;
        id release = status == 200 && data != nil ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
        id tag = [release isKindOfClass:NSDictionary.class] ? release[@"tag_name"] : nil;
        NSData *name = [tag isKindOfClass:NSString.class] ? [tag dataUsingEncoding:NSUTF8StringEncoding] : nil;
        dispatch_async(dispatch_get_main_queue(), ^{
            busy = false;
            hemodiff_shell_answer(status, name);
        });
    }] resume];
}

void hemodiff_shell_notice(const uint8_t *title, uint64_t title_len, const uint8_t *text, uint64_t text_len,
                           const uint8_t *button, uint64_t button_len, const uint8_t *value, uint64_t value_len) {
    NSAlert *alert = [NSAlert new];
    alert.messageText = text_of(title, title_len);
    alert.informativeText = text_of(text, text_len);
    NSString *target = text_of(value, value_len);
    if (value_len > 0) [alert addButtonWithTitle:text_of(button, button_len)];
    [alert addButtonWithTitle:value_len > 0 ? @"Later" : @"OK"];
    void (^done)(NSModalResponse) = ^(NSModalResponse answer) {
        if (target.length == 0 || answer != NSAlertFirstButtonReturn) return;
        if ([target hasPrefix:@"https://"]) {
            [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:target]];
        } else {
            [NSPasteboard.generalPasteboard clearContents];
            [NSPasteboard.generalPasteboard setString:target forType:NSPasteboardTypeString];
        }
    };
    // The toolkit draws its window while a sheet is open, but not while a modal alert is.
    for (NSWindow *window in NSApp.windows) {
        if (window.delegate == nil || !window.isVisible || window.attachedSheet != nil || [window isKindOfClass:NSPanel.class]) continue;
        [alert beginSheetModalForWindow:window completionHandler:done];
        return;
    }
}
