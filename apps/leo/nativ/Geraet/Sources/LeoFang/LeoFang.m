#import "LeoFang.h"

NSString *_Nullable LeoFange(void (NS_NOESCAPE ^tun)(void)) {
    @try {
        tun();
        return nil;
    } @catch (NSException *a) {
        return a.reason ?: a.name;
    }
}
