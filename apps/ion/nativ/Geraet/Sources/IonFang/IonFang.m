#import "IonFang.h"

NSString *_Nullable IonFange(void (NS_NOESCAPE ^tun)(void)) {
    @try {
        tun();
        return nil;
    } @catch (NSException *a) {
        return a.reason ?: a.name;
    }
}
