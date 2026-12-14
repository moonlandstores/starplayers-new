export function startPublicMatch({runBoardCmd,count,name}) {return runBoardCmd('create',{mode:'online',count,name,botFallback:false});}
