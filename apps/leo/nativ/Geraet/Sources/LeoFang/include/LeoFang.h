#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
/// Führt `tun` aus und fängt Ausnahmen, die Apples Tonschicht wirft und Swift nicht fangen kann. Liefert den Grund oder nil.
FOUNDATION_EXPORT NSString *_Nullable LeoFange(void (NS_NOESCAPE ^tun)(void));
NS_ASSUME_NONNULL_END
