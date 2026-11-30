#import <React/RCTBridgeModule.h>

@interface TraydAppInfo : NSObject <RCTBridgeModule>
@end

@implementation TraydAppInfo

RCT_EXPORT_MODULE()

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (NSDictionary *)constantsToExport
{
  NSDictionary *info = [[NSBundle mainBundle] infoDictionary];
  return @{
    @"version" : info[@"CFBundleShortVersionString"] ?: @"0",
    @"build" : info[@"CFBundleVersion"] ?: @"0",
  };
}

@end
