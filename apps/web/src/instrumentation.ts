export async function register() {
  // 确保只在 Node.js 运行时打印，避免 Edge Runtime 重复
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const cyan = '\x1b[36m';
    const green = '\x1b[32m';
    const yellow = '\x1b[33m';
    const reset = '\x1b[0m';
    const bold = '\x1b[1m';

    const banner = `
${cyan}
           __     __)                      \u200ARex
          (, /|  /|   ,                         
            / | / |     _  __   _____
         ) /  |/  |__(_(_/_/ (_(_) / (_
        (_/   '       .-/              
                     (_/               
                                      mignonFramework By NextJS                    
${reset}
${green}    Agent Service Online${reset}
${bold}     System Ready${reset}
${yellow}  
注意:如果使用state功能, 想更改的话, 请在你的python定义state中的类添加:
state_dictionary_graph: List[str]
此为追踪state变化的字段, 并且, 此state的删除并非是真正删除而是置为null, 根据langraph及
langchain的文档可知, state贯穿整个生命周期.因此如果想要删除请新开thread.
${reset}
    `;

    console.log(banner);
  }
}